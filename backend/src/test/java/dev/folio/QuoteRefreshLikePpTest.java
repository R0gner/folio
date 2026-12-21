package dev.folio;

import static dev.folio.StubQuoteFeed.closes;
import static dev.folio.StubQuoteFeed.quote;
import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.sun.net.httpserver.HttpServer;
import dev.folio.StubQuoteFeed.Script;
import dev.folio.core.ErrorReporter;
import dev.folio.core.PortfolioClientAdapter;
import dev.folio.core.QuoteDownload;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalDate;
import java.util.List;
import java.util.Optional;
import java.util.concurrent.CopyOnWriteArrayList;
import name.abuchen.portfolio.model.Account;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.Portfolio;
import name.abuchen.portfolio.model.PortfolioTransaction;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.model.SecurityPrice;
import name.abuchen.portfolio.model.SecurityProperty;
import name.abuchen.portfolio.money.Values;
import name.abuchen.portfolio.online.FeedConfigurationException;
import name.abuchen.portfolio.online.QuoteFeed;
import name.abuchen.portfolio.online.QuoteFeed.HistoricalUpdatePolicy;
import name.abuchen.portfolio.online.QuoteFeedData;
import name.abuchen.portfolio.online.impl.FinnhubQuoteFeed;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;

/**
 * A quote refresh treats closing prices and the latest quote like PP desktop's price update (UpdatePricesJob:
 * Task.HistoricalTask, then Task.LatestTask), whichever way it is started. Expected values are PP's.
 */
class QuoteRefreshLikePpTest {

    /** The two ways to load quotes: the button for the whole file and the maintenance page of one security. */
    enum Trigger { FILE, SECURITY }

    private static final LocalDate TODAY = LocalDate.now();
    private static final LocalDate YESTERDAY = TODAY.minusDays(1);
    private static final String API = "/api/v1/files/quotes";
    private static final String DATASET = "prc_hicp_minr@I25/TOTAL";

    @TempDir
    Path tempDir;

    @BeforeAll
    static void installFeed() {
        StubQuoteFeed.install();
    }

    @AfterAll
    static void uninstallFeed() {
        StubQuoteFeed.uninstall();
    }

    @AfterEach
    void resetFeed() {
        StubQuoteFeed.reset();
    }

    // ---- latest quote --------------------------------------------------------------------------

    @ParameterizedTest
    @EnumSource(Trigger.class)
    void theCloseReplacesTheIntradayPriceOfTheSameDay(Trigger trigger) throws Exception {
        Security share = share("SHARE", price(YESTERDAY, 100));
        share.setLatest(quote(TODAY, 101)); // stored by PP desktop at 11:00
        StubQuoteFeed.script("SHARE", Script.merge(
            closes(quote(YESTERDAY, 100), quote(TODAY, 105)), quote(TODAY, 105)));

        try (TestApp app = start(share)) {
            assertEquals(1010, marketValue(app), 1e-9);
            assertTrue(refresh(app, trigger, share));
            assertEquals(1050, marketValue(app), 1e-9);
            assertFalse(refresh(app, trigger, share), "the same answer again");
        }
    }

    @ParameterizedTest
    @EnumSource(Trigger.class)
    void aLatestQuoteNewerThanTheLastCloseStays(Trigger trigger) throws Exception {
        Security silent = share("SILENT", price(YESTERDAY.minusDays(1), 99));
        silent.setLatest(quote(TODAY, 101));
        Security lagging = share("LAGGING", price(YESTERDAY.minusDays(1), 99));
        lagging.setLatest(quote(TODAY, 101));
        Security broken = share("BROKEN", price(YESTERDAY.minusDays(1), 99));
        broken.setLatest(quote(TODAY, 101));
        QuoteFeedData yesterday = closes(quote(YESTERDAY, 100));
        StubQuoteFeed.script("SILENT", Script.merge(yesterday, null));
        StubQuoteFeed.script("LAGGING", Script.merge(yesterday, quote(YESTERDAY, 100)));
        StubQuoteFeed.script("BROKEN", Script.merge(yesterday, null).withLatest(() -> {
            throw new FeedConfigurationException();
        }));

        try (TestApp app = start(silent, lagging, broken)) {
            for (Security s : List.of(silent, lagging, broken)) {
                refresh(app, trigger, s);
                Security saved = reload(s);
                assertEquals(List.of(price(YESTERDAY.minusDays(1), 99), price(YESTERDAY, 100)), saved.getPrices());
                assertEquals(quote(TODAY, 101), saved.getLatest(), s.getName());
            }
            assertEquals(3 * 1010, marketValue(app), 1e-9);
        }
    }

    @ParameterizedTest
    @EnumSource(Trigger.class)
    void theLatestQuoteComesFromItsOwnFeedAndTicker(Trigger trigger) throws Exception {
        Security own = share("OWN", price(YESTERDAY, 100));
        own.setLatestFeed(StubQuoteFeed.ID);
        own.setPropertyValue(SecurityProperty.Type.FEED, QuoteFeed.TICKER_SYMBOL_LATEST, "OWN.LIVE");
        Security manual = share("MANUAL-LATEST", price(YESTERDAY.minusDays(1), 99));
        manual.setLatestFeed(QuoteFeed.MANUAL);
        manual.setLatest(quote(YESTERDAY, 88));
        StubQuoteFeed.script("OWN", Script.merge(closes(quote(YESTERDAY, 100)), quote(TODAY, 1)));
        StubQuoteFeed.script("OWN.LIVE", Script.merge(closes(quote(YESTERDAY, 2)), quote(TODAY, 105)));
        StubQuoteFeed.script("MANUAL-LATEST", Script.merge(closes(quote(YESTERDAY, 100)), quote(TODAY, 1)));

        try (TestApp app = start(own, manual)) {
            refresh(app, trigger, own);
            refresh(app, trigger, manual);
            assertEquals(quote(TODAY, 105), reload(own).getLatest());
            assertEquals("OWN", reload(own).getTickerSymbol());
            assertEquals(quote(YESTERDAY, 88), reload(manual).getLatest(), "manual latest quote: no feed to ask");
        }
    }

    @Test
    void aLatestFeedWithoutItsKeyDoesNotHoldBackTheCloses() throws Exception {
        Security share = share("SHARE", price(YESTERDAY, 100));
        share.setLatestFeed(FinnhubQuoteFeed.ID);
        StubQuoteFeed.script("SHARE", Script.merge(closes(quote(TODAY, 105)), quote(TODAY, 1)));
        try (TestApp app = start(share)) {
            JsonNode result = app.json("POST", API + "/quotes/refresh", null, 200);
            assertEquals(1, result.get("updatedSecurities").asInt(), result.toString());
            assertEquals(1, result.get("missingCredentials").asInt(), result.toString());
            assertEquals(0, result.get("skippedSecurities").asInt(), result.toString());
            assertEquals(1050, marketValue(app), 1e-9);
        }
    }

    // ---- replaced series -----------------------------------------------------------------------

    @ParameterizedTest
    @EnumSource(Trigger.class)
    void aRebasedSeriesReplacesTheOldOneOnce(Trigger trigger) throws Exception {
        LocalDate nov = LocalDate.of(2025, 11, 1);
        LocalDate dec = LocalDate.of(2025, 12, 1);
        LocalDate jan = LocalDate.of(2026, 1, 1);
        // Only adding would leave November at 122.00 (2015 = 100) next to December at 100.67 (2025 = 100).
        Security hicp = share("DE", price(nov, 122.00), price(dec, 122.40));
        Security manual = share("HOUSE", price(dec, 250), price(jan, 251));
        manual.setFeed(QuoteFeed.MANUAL);
        Security merging = share("MERGING", price(dec, 7), price(jan, 8));
        QuoteFeedData rebased = closes(quote(nov, 100.34), quote(dec, 100.67), quote(jan, 100.79));
        StubQuoteFeed.script("DE", Script.merge(rebased, null)
            .withPolicy(HistoricalUpdatePolicy.REPLACE_IF_SOURCE_CHANGED, DATASET));
        StubQuoteFeed.script("MERGING", Script.merge(closes(quote(jan.plusMonths(1), 9)), null));

        try (TestApp app = start(hicp, manual, merging)) {
            int backups = backups(app);
            assertTrue(refresh(app, trigger, hicp));
            Security saved = reload(hicp);
            assertEquals(List.of(price(nov, 100.34), price(dec, 100.67), price(jan, 100.79)), saved.getPrices());
            assertEquals(Optional.of(DATASET),
                saved.getPropertyValue(SecurityProperty.Type.FEED, QuoteFeed.HISTORICAL_DATA_IDENTITY));
            assertEquals(manual.getPrices(), reload(manual).getPrices(), "manually entered prices");
            assertTrue(reload(merging).getPrices().containsAll(merging.getPrices()), "a feed that only adds");

            JsonNode entry = app.get(API + "/audit").get("entries").get(0);
            assertEquals("QUOTES_REFRESHED", entry.get("action").asText());
            assertTrue(entry.get("summary").asText().contains(trigger == Trigger.FILE
                ? "replaced the price series of 'DE'" : "'DE'"), entry.toString());
            assertEquals(backups + 1, backups(app));

            // From now on the feed adds: a stored close stays although the feed reports another one.
            StubQuoteFeed.script("DE", Script.merge(closes(quote(dec, 1), quote(jan, 100.79)), null)
                .withPolicy(HistoricalUpdatePolicy.REPLACE_IF_SOURCE_CHANGED, DATASET));
            byte[] before = Files.readAllBytes(file());
            assertFalse(refresh(app, trigger, hicp));
            assertArrayEquals(before, Files.readAllBytes(file()));
            assertEquals(backups + 1, backups(app));

            // The snapshot taken before the replacement brings the old series back.
            app.json("POST", API + "/backups/" + entry.get("backupId").asText() + "/restore", "{}", 200);
            assertEquals(hicp.getPrices(), reload(hicp).getPrices());
        }
    }

    @ParameterizedTest
    @EnumSource(Trigger.class)
    void aFailedOrEmptyAnswerDeletesNothingAndWritesNothing(Trigger trigger) throws Exception {
        QuoteFeedData partial = closes(quote(TODAY, 5));
        partial.addError(new IOException("page 2 of 2 failed"));
        List<StubQuoteFeed.Answer<QuoteFeedData>> answers = List.of(
            QuoteFeedData::new,
            () -> QuoteFeedData.withError(new IOException("503")),
            () -> partial,
            () -> closes(quote(TODAY.plusDays(40), 5)),
            () -> {
                throw new FeedConfigurationException("404");
            });
        for (HistoricalUpdatePolicy policy : List.of(
                HistoricalUpdatePolicy.REPLACE, HistoricalUpdatePolicy.REPLACE_IF_SOURCE_CHANGED)) {
            for (int i = 0; i < answers.size(); i++) {
                Path dir = Files.createDirectory(tempDir.resolve(policy + "-" + i));
                Security hicp = share("DE", price(YESTERDAY, 122));
                StubQuoteFeed.script("DE", Script.merge(null, null).withCloses(answers.get(i)).withPolicy(policy, DATASET));
                try (TestApp app = start(dir, hicp)) {
                    byte[] before = Files.readAllBytes(dir.resolve("quotes.portfolio"));
                    int backups = backups(app);
                    assertFalse(refresh(app, trigger, hicp), policy + " answer " + i);
                    assertArrayEquals(before, Files.readAllBytes(dir.resolve("quotes.portfolio")));
                    assertEquals(backups, backups(app));
                    assertEquals(1220, marketValue(app), 1e-9);
                }
            }
        }
    }

    @Test
    void aPartlyFailedAnswerAddsWhatArrivedAndCountsAsFailed() throws Exception {
        Security share = share("SHARE", price(YESTERDAY, 100));
        QuoteFeedData partial = closes(quote(TODAY, 105));
        partial.addError(new IOException("page 2 of 2 failed"));
        StubQuoteFeed.script("SHARE", Script.merge(partial, null));
        try (TestApp app = start(share)) {
            JsonNode result = app.json("POST", API + "/quotes/refresh", null, 200);
            assertEquals(1, result.get("updatedSecurities").asInt(), result.toString());
            assertEquals(1, result.get("failedSecurities").asInt(), result.toString());
            assertEquals("SHARE: page 2 of 2 failed", result.get("errors").get(0).asText());
            assertEquals(List.of(price(YESTERDAY, 100), price(TODAY, 105)), reload(share).getPrices());
        }
    }

    @ParameterizedTest
    @EnumSource(Trigger.class)
    void aFeedThatAlwaysReplacesWritesOnlyWhenThePricesDiffer(Trigger trigger) throws Exception {
        Security share = share("ALWAYS", price(YESTERDAY.minusDays(1), 99), price(YESTERDAY, 100));
        Script script = Script.merge(closes(quote(YESTERDAY.minusDays(1), 99), quote(YESTERDAY, 100)), null)
            .withPolicy(HistoricalUpdatePolicy.REPLACE, null);
        StubQuoteFeed.script("ALWAYS", script);

        try (TestApp app = start(share)) {
            long revision = revision(app);
            assertFalse(refresh(app, trigger, share));
            assertEquals(revision, revision(app));

            StubQuoteFeed.script("ALWAYS", script.withCloses(() -> closes(quote(YESTERDAY, 50))));
            assertTrue(refresh(app, trigger, share));
            assertEquals(List.of(price(YESTERDAY, 50)), reload(share).getPrices());
        }
    }

    // ---- write path ----------------------------------------------------------------------------

    @Test
    void aDryRunAsksNoFeed() throws Exception {
        Security share = share("SHARE", price(YESTERDAY, 100));
        Script script = Script.merge(closes(quote(TODAY, 105)), quote(TODAY, 105));
        StubQuoteFeed.script("SHARE", script);
        try (TestApp app = start(share)) {
            JsonNode preview = app.json("POST", API + "/changes", """
                {"dryRun":true,"changes":[{"op":"instrument.refreshQuotes","input":{"uuid":"%s"}}]}"""
                .formatted(share.getUUID()), 200);
            assertTrue(preview.get("dryRun").asBoolean(), preview.toString());
            assertEquals(0, script.requests().get());
            assertEquals(1000, marketValue(app), 1e-9);
        }
    }

    /** PP's feeds log a latest quote they cannot load; outside OSGi that log call used to throw. */
    @Test
    void anUnreachableFeedIsOneFailureAndNoCrash() throws Exception {
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/quotes", exchange -> {
            exchange.sendResponseHeaders(500, -1);
            exchange.close();
        });
        server.start();
        List<Throwable> crashes = new CopyOnWriteArrayList<>();
        ErrorReporter.setSink((where, e) -> crashes.add(e));
        Security fund = share("FUND", price(YESTERDAY, 100));
        fund.setFeed("GENERIC_HTML_TABLE");
        fund.setFeedURL("http://127.0.0.1:" + server.getAddress().getPort() + "/quotes");
        try (TestApp app = start(fund)) {
            JsonNode result = app.json("POST", API + "/quotes/refresh", null, 200);
            assertEquals(1, result.get("failedSecurities").asInt(), result.toString());
            assertEquals(1, result.get("errors").size(), result.toString());
            assertFalse(result.get("saved").asBoolean(), result.toString());
            assertEquals(List.of(), List.copyOf(crashes));
        } finally {
            ErrorReporter.setSink(null);
            server.stop(0);
        }
    }

    // ---- helpers -------------------------------------------------------------------------------

    private static SecurityPrice price(LocalDate date, double value) {
        return new SecurityPrice(date, Values.Quote.factorize(value));
    }

    /** A security on the stub feed, scripted by its ticker, which is also its name. */
    private static Security share(String ticker, SecurityPrice... prices) {
        Security s = new Security(ticker, "EUR");
        s.setTickerSymbol(ticker);
        s.setFeed(StubQuoteFeed.ID);
        for (SecurityPrice p : prices) s.addPrice(p);
        return s;
    }

    private TestApp start(Security... securities) throws Exception {
        return start(tempDir, securities);
    }

    /** Folio on a file that holds ten shares of each security. */
    private static TestApp start(Path dir, Security... securities) throws Exception {
        Client client = new Client();
        client.setBaseCurrency("EUR");
        Account cash = new Account("Cash");
        cash.setCurrencyCode("EUR");
        client.addAccount(cash);
        Portfolio depot = new Portfolio("Depot");
        depot.setReferenceAccount(cash);
        client.addPortfolio(depot);
        for (Security s : securities) {
            client.addSecurity(s);
            depot.addTransaction(new PortfolioTransaction(TODAY.minusDays(20).atStartOfDay(), "EUR",
                Values.Amount.factorize(1000), s, Values.Share.factorize(10),
                PortfolioTransaction.Type.DELIVERY_INBOUND, 0, 0));
        }
        new PortfolioClientAdapter().saveNew(client, dir.resolve("quotes.portfolio"), false);
        return TestApp.startEmpty(dir);
    }

    /** The first quotes of a security created from the search are downloaded into a copy, without a lock. */
    @Test
    void aDownloadIntoACopyIsTakenOverCompletelyButNotForAnotherFeed() {
        Script script = Script.merge(closes(quote(YESTERDAY, 100)), quote(TODAY, 101))
            .withPolicy(HistoricalUpdatePolicy.REPLACE_IF_SOURCE_CHANGED, DATASET);
        StubQuoteFeed.script("NEW", script);
        Security live = new Security("New", "EUR");
        live.setFeed(StubQuoteFeed.ID);
        live.setTickerSymbol("NEW");
        Security copy = live.deepCopy();
        assertTrue(QuoteDownload.run(copy, feed -> true).changed());

        Security moved = live.deepCopy();
        moved.setTickerSymbol("OTHER");
        assertFalse(QuoteDownload.adopt(copy, moved));
        assertEquals(0, moved.getPrices().size());

        assertTrue(QuoteDownload.adopt(copy, live));
        assertEquals(copy.getPrices(), live.getPrices());
        assertEquals(copy.getLatest(), live.getLatest());
        assertFalse(QuoteDownload.run(live, feed -> true).changed(), "the next refresh finds everything in place");
        assertFalse(QuoteDownload.adopt(copy, live));
    }

    /** Loads the quotes; true when the file was written. */
    private static boolean refresh(TestApp app, Trigger trigger, Security security) throws Exception {
        long before = revision(app);
        JsonNode res = trigger == Trigger.FILE
            ? app.json("POST", API + "/quotes/refresh", null, 200)
            : app.json("POST", API + "/changes", """
                {"changes":[{"op":"instrument.refreshQuotes","input":{"uuid":"%s"}}]}"""
                .formatted(security.getUUID()), 200);
        boolean saved = res.get(trigger == Trigger.FILE ? "saved" : "changed").asBoolean();
        assertEquals(saved, revision(app) > before, res.toString());
        return saved;
    }

    private static long revision(TestApp app) throws Exception {
        return app.get("/api/v1/files").get("files").get(0).get("revision").asLong();
    }

    private static int backups(TestApp app) throws Exception {
        return app.get(API + "/backups").get("backups").size();
    }

    private static double marketValue(TestApp app) throws Exception {
        double sum = 0;
        for (JsonNode h : app.get(API + "/holdings").get("holdings")) sum += h.get("marketValue").asDouble();
        return sum;
    }

    private Path file() {
        return tempDir.resolve("quotes.portfolio");
    }

    /** The security as the saved file holds it. */
    private Security reload(Security security) throws IOException {
        return new PortfolioClientAdapter().load(file(), null).getSecurities().stream()
            .filter(s -> s.getUUID().equals(security.getUUID())).findFirst().orElseThrow();
    }
}
