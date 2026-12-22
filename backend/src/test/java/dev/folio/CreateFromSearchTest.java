package dev.folio;

import static dev.folio.FakeSearch.BAYER;
import static dev.folio.FakeSearch.coin;
import static dev.folio.FakeSearch.pp;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.sun.net.httpserver.HttpServer;
import dev.folio.FakeSearch.Item;
import dev.folio.FakeSearch.Source;
import dev.folio.core.CoreErrors.CoreValidationException;
import dev.folio.core.PortfolioClientAdapter;
import dev.folio.core.PortfolioImportAdapter;
import dev.folio.core.PortfolioWriteAdapter;
import dev.folio.core.ops.OpContext;
import dev.folio.core.ops.Operation;
import dev.folio.core.ops.OperationCatalog;
import dev.folio.core.search.OfferId;
import dev.folio.core.search.ResolvedOffer;
import dev.folio.core.search.SecuritySource;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.time.Duration;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.atomic.AtomicInteger;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.model.SecurityProperty;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.junit.jupiter.api.io.TempDir;

/** {@code instrument.createFromSearch} end to end: search, preview, create, reload with PP, quotes in the background. */
@Timeout(120)
class CreateFromSearchTest {

    private static final String FUND = "LU0000000001";

    @TempDir
    Path tempDir;

    private final CountDownLatch quotes = new CountDownLatch(1);
    private final AtomicInteger downloads = new AtomicInteger();
    private HttpServer feed;
    private TestApp app;

    /** A quote page of a feed PP reads itself; it answers once the test lets it. */
    @BeforeEach
    void start() throws Exception {
        feed = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        LocalDate day = LocalDate.now().minusDays(10);
        byte[] html = ("<html><body><table><tr><th>Date</th><th>Close</th></tr><tr><td>" + day.minusYears(1)
            + "</td><td>90.00</td></tr><tr><td>" + day + "</td><td>101.50</td></tr><tr><td>" + day.plusDays(1)
            + "</td><td>102.25</td></tr></table></body></html>").getBytes(StandardCharsets.UTF_8);
        feed.createContext("/quotes", exchange -> {
            downloads.incrementAndGet();
            try {
                quotes.await();
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
            exchange.getResponseHeaders().add("Content-Type", "text/html; charset=utf-8");
            exchange.sendResponseHeaders(200, html.length);
            exchange.getResponseBody().write(html);
            exchange.close();
        });
        feed.setExecutor(java.util.concurrent.Executors.newVirtualThreadPerTaskExecutor());
        feed.start();
        String url = "http://127.0.0.1:" + feed.getAddress().getPort() + "/quotes";
        Item fund = new Item("Testfonds", "FUND", FUND, "A0TEST", "mutual fund", "XFRA", "USD", "GENERIC_HTML_TABLE", url, List.of());
        app = TestApp.startWithSearch(tempDir, List.of(
            Source.of("PP", FakeSearch.BAYER_AT_PP, pp("SHELL PLC", "GB00BP6MXD84", "common stock", "SHEL.L GBX XLON")).open(),
            Source.of("LOCAL", fund).open(),
            Source.of("COINGECKO", coin("bitcoin", "Bitcoin", "BTC")).open(),
            // Like Yahoo's rows it states no currency, but its feed is the local one.
            new SecuritySource("OPEN", "Open", false, lookup -> List.of(new Item("Us Share", "USS", null, null, "equity", "NMS",
                null, "GENERIC_HTML_TABLE", url, List.of())))));
    }

    @AfterEach
    void stop() {
        quotes.countDown();
        app.close();
        feed.stop(0);
    }

    private JsonNode hit(String query, String name) throws Exception {
        for (JsonNode h : app.get("/api/v1/files/sample/search/securities?answered=3&q=" + query).get("results")) {
            if (h.get("name").asText().equals(name)) return h;
        }
        throw new AssertionError("no hit " + name);
    }

    private static String offer(JsonNode hit, String currency) {
        for (JsonNode l : hit.get("listings")) {
            if (currency == null ? l.get("currency").isNull() : currency.equals(l.path("currency").asText())) {
                return l.get("offers").get(0).get("id").asText();
            }
        }
        throw new AssertionError("no listing in " + currency);
    }

    private static String create(String offer, String... fields) {
        ObjectNode input = TestApp.JSON.createObjectNode().put("offer", offer);
        for (int i = 0; i < fields.length; i += 2) {
            if ("manualQuotes".equals(fields[i])) input.put(fields[i], Boolean.valueOf(fields[i + 1]));
            else input.put(fields[i], fields[i + 1]);
        }
        ObjectNode change = TestApp.JSON.createObjectNode().put("op", "instrument.createFromSearch").put("ref", "$new");
        change.set("input", input);
        ObjectNode body = TestApp.JSON.createObjectNode();
        body.putArray("changes").add(change);
        return body.toString();
    }

    /** The security as PP reads it back from the saved file. */
    private Security onDisk(String uuid) throws IOException {
        Client client = new PortfolioClientAdapter().load(tempDir.resolve("sample.xml"), null);
        return client.getSecurities().stream().filter(s -> s.getUUID().equals(uuid)).findFirst().orElse(null);
    }

    @Test
    void theCreatedSecurityIsWhatPortfolioPerformanceWouldStore() throws Exception {
        JsonNode res = app.changes(create(offer(hit("bayer", "BAYER AG-REG"), "EUR"), "wkn", "BAY001", "note", "from search"), 200);
        JsonNode result = res.get("results").get(0).get("result");
        assertTrue(result.get("quotesPending").asBoolean());
        Security s = onDisk(res.get("results").get(0).get("uuid").asText());
        assertEquals("BAYER AG-REG", s.getName());
        assertEquals("BAYN.DE", s.getTickerSymbol());
        assertEquals("EUR", s.getCurrencyCode());
        assertEquals("PP", s.getFeed());
        assertNull(s.getFeedURL());
        assertEquals(BAYER, s.getIsin());
        assertEquals("BAY001", s.getWkn());
        assertEquals("from search", s.getNote());

        // The sample file has Bitcoin in EUR: that one is refused, the same coin in another currency is not.
        JsonNode bitcoin = hit("bitcoin", "Bitcoin");
        assertFalse(bitcoin.get("securityUuid").isNull());
        assertEquals("instrument-exists", app.changes(create(offer(bitcoin, "EUR")), 409).get("code").asText());
        res = app.changes(create(offer(bitcoin, "USD"), "currency", "USD"), 200);
        s = onDisk(res.get("results").get(0).get("uuid").asText());
        assertEquals("BTC", s.getTickerSymbol());
        assertEquals("USD", s.getCurrencyCode(), "not the file's EUR, which PP falls back to");
        assertEquals("COINGECKO", s.getFeed());
        assertEquals("MANUAL", s.getLatestFeed());
        assertEquals("bitcoin", s.getPropertyValue(SecurityProperty.Type.FEED, "COINGECKOCOINID").orElse(null));

        res = app.changes(create(offer(hit("shell", "SHELL PLC"), "GBX"), "currency", "GBp"), 200);
        assertEquals("GBX", onDisk(res.get("results").get(0).get("uuid").asText()).getCurrencyCode());
    }

    @Test
    void aListingWithoutCurrencyNeedsOneAndAWrongOneIsRefused() throws Exception {
        quotes.countDown();
        int backups = app.backupCount();
        String open = offer(hit("us", "Us Share"), null);
        assertEquals("search-currency-required", app.changes(create(open), 422).get("code").asText());
        assertEquals("currency-unknown", app.changes(create(open, "currency", "ABC"), 422).get("code").asText());
        String euro = offer(hit("bayer", "BAYER AG-REG"), "EUR");
        JsonNode problem = app.changes(create(euro, "currency", "USD"), 422);
        assertEquals("search-currency-mismatch", problem.get("code").asText());
        assertEquals("EUR", problem.get("params").get("expected").asText());
        assertEquals("search-currency-mismatch",
            app.changes(create(offer(hit("shell", "SHELL PLC"), "GBX"), "currency", "GBP"), 422).get("code").asText());
        assertEquals(backups, app.backupCount(), "nothing was written");

        JsonNode res = app.changes(create(open, "currency", "usd"), 200);
        assertEquals("USD", onDisk(res.get("results").get(0).get("uuid").asText()).getCurrencyCode());
    }

    @Test
    void theUnitOfTheQuotesGoesBeforeTheCurrencyOfTheListing() throws Exception {
        String id = offer(hit("bayer", "BAYER AG-REG"), "EUR");
        OperationCatalog catalog = new OperationCatalog(new PortfolioWriteAdapter(), new PortfolioImportAdapter(),
            () -> FakeSearch.offering((offer, manual) -> new ResolvedOffer(OfferId.decode(offer),
                FakeSearch.yahoo("Bayer AG", "BAYN.DE", "GER"), "Bayer AG", manual ? "EUR" : "USD")));
        assertEquals("USD", created(catalog, id, null, false));
        assertEquals("USD", created(catalog, id, "USD", false));
        assertEquals("EUR", created(catalog, id, "EUR", true));
        CoreValidationException e = assertThrows(CoreValidationException.class, () -> created(catalog, id, "EUR", false));
        assertEquals("USD", e.params().get("expected"));
    }

    private static String created(OperationCatalog catalog, String offer, String currency, boolean manual) throws Exception {
        Operation<Object> op = catalog.get("instrument.createFromSearch");
        ObjectNode in = TestApp.JSON.createObjectNode().put("offer", offer).put("currency", currency).put("manualQuotes", manual);
        Object input = TestApp.JSON.treeToValue(in, op.inputType());
        Client client = new Client();
        op.apply(client, input, new OpContext(false, null, new ArrayList<>(), event -> { }).withPrepared(op.preparation().apply(input)));
        return client.getSecurities().get(0).getCurrencyCode();
    }

    @Test
    void creationDoesNotWaitForTheQuotesWhichArriveInTheBackground() throws Exception {
        JsonNode res = app.changes(create(offer(hit("fonds", "Testfonds"), "USD")), 200);
        String uuid = res.get("results").get(0).get("uuid").asText();
        // The feed is still holding its answer back, and the file can be read and written meanwhile.
        assertTrue(Poll.until(() -> downloads.get() == 1, Duration.ofSeconds(20)));
        assertEquals(0, onDisk(uuid).getPrices().size());
        app.changes("{\"changes\":[{\"op\":\"instrument.update\",\"input\":{\"uuid\":\"" + uuid + "\",\"note\":\"meanwhile\"}}]}", 200);
        int backups = app.backupCount();

        quotes.countDown();
        assertTrue(Poll.until(() -> {
            try {
                return onDisk(uuid).getPrices().size() == 3;
            } catch (IOException e) {
                return false; // being replaced right now
            }
        }, Duration.ofSeconds(20)));
        assertEquals("meanwhile", onDisk(uuid).getNote());
        assertEquals(LocalDate.now().minusDays(9), onDisk(uuid).getLatest().getDate(), "the latest quote comes along, like in PP");
        assertEquals(1, downloads.get());
        assertEquals(backups, app.backupCount(), "prices of a new security take no snapshot slot");
        assertTrue(Poll.until(() -> {
            try {
                JsonNode latest = app.get("/api/v1/files/sample/audit").get("entries").get(0);
                return "QUOTES_REFRESHED".equals(latest.get("action").asText());
            } catch (Exception e) {
                throw new AssertionError(e);
            }
        }, Duration.ofSeconds(20)));
    }

    @Test
    void aFeedThatFailsInTheBackgroundIsNoticed() throws Exception {
        feed.removeContext("/quotes");
        app.changes(create(offer(hit("fonds", "Testfonds"), "USD")), 200);
        assertTrue(Poll.until(() -> {
            try {
                for (JsonNode n : app.get("/api/v1/notices").get("notices")) {
                    if (n.get("kind").asText().equals("quote-refresh-failed") && n.toString().contains("Testfonds")) return true;
                }
                return false;
            } catch (Exception e) {
                throw new AssertionError(e);
            }
        }, Duration.ofSeconds(20)));
    }

    @Test
    void aDryRunChecksEverythingAndWritesNothing() throws Exception {
        long revision = app.registry.require("sample").revision();
        JsonNode res = app.json("POST", "/api/v1/files/sample/changes?dryRun=true", create(offer(hit("fonds", "Testfonds"), "USD")), 200);
        assertTrue(res.get("dryRun").asBoolean());
        assertTrue(res.get("changed").asBoolean());
        assertEquals("Testfonds", res.get("results").get(0).get("result").get("security").get("name").asText());
        assertEquals(revision, app.registry.require("sample").revision());
        assertTrue(hit("fonds", "Testfonds").get("securityUuid").isNull());
        assertEquals(0, downloads.get());
    }

    @Test
    void theSecurityAndItsWatchlistEntryAreSavedTogetherOrNotAtAll() throws Exception {
        app.changes("{\"changes\":[{\"op\":\"watchlist.create\",\"input\":{\"name\":\"Found\"}}]}", 200);
        String id = offer(hit("bayer", "BAYER AG-REG"), "EUR");
        ObjectNode body = (ObjectNode) TestApp.JSON.readTree(create(id));
        body.withArray("changes").addObject().put("op", "watchlist.update").putObject("input").put("name", "Missing")
            .putArray("add").add("$new");
        app.changes(body.toString(), 404);
        assertTrue(hit("bayer", "BAYER AG-REG").get("securityUuid").isNull());

        ((ObjectNode) body.get("changes").get(1).get("input")).put("name", "Found");
        String uuid = app.changes(body.toString(), 200).get("results").get(0).get("uuid").asText();
        Client client = new PortfolioClientAdapter().load(tempDir.resolve("sample.xml"), null);
        assertEquals(List.of(uuid), client.getWatchlists().stream().filter(w -> w.getName().equals("Found"))
            .flatMap(w -> w.getSecurities().stream()).map(Security::getUUID).toList());

        // The search shows it as known now, and a second attempt says so instead of adding a twin.
        JsonNode again = hit("bayer", "BAYER AG-REG");
        assertEquals(uuid, again.get("securityUuid").asText());
        JsonNode problem = app.changes(create(id), 409);
        assertEquals("instrument-exists", problem.get("code").asText());
        assertEquals("BAYER AG-REG", problem.get("params").get("name").asText());
        assertEquals(uuid, problem.get("params").get("uuid").asText());
        problem = app.changes("{\"changes\":[{\"op\":\"instrument.create\",\"input\":{\"name\":\"Twin\",\"isin\":\"" + BAYER + "\"}}]}", 409);
        assertEquals(uuid, problem.get("params").get("uuid").asText());
    }

    @Test
    void manualQuotesLeaveNoTraceOfTheFeed() throws Exception {
        JsonNode res = app.changes(create(offer(hit("bitcoin", "Bitcoin"), "USD"), "manualQuotes", "true", "name", "My coin"), 200);
        assertFalse(res.get("results").get(0).get("result").get("quotesPending").asBoolean());
        Security s = onDisk(res.get("results").get(0).get("uuid").asText());
        assertEquals("My coin", s.getName());
        assertEquals("MANUAL", s.getFeed());
        assertNull(s.getLatestFeed());
        assertEquals(0, s.getProperties().count());
    }

    @Test
    void thePreviewShowsThreeMonthsAndSavesNothing() throws Exception {
        quotes.countDown();
        String id = offer(hit("fonds", "Testfonds"), "USD");
        JsonNode preview = app.get("/api/v1/files/sample/search/quote-preview?offer=" + id);
        assertEquals("GENERIC_HTML_TABLE", preview.get("feed").asText());
        assertEquals("USD", preview.get("currency").asText());
        assertEquals(2, preview.get("priceCount").asInt(), "last year's price is no recent one");
        assertEquals(102.25, preview.get("prices").get(1).get("close").asDouble());
        assertEquals(0, preview.get("errors").size());
        app.get("/api/v1/files/sample/search/quote-preview?offer=" + id);
        assertEquals(1, downloads.get(), "kept for a few minutes");

        JsonNode blocked = app.get("/api/v1/files/sample/search/quote-preview?offer=" + offer(hit("shell", "SHELL PLC"), "GBX"));
        assertEquals(0, blocked.get("priceCount").asInt());
        assertTrue(blocked.get("errors").get(0).asText().contains("needs a login"));
        for (String junk : List.of("", "x", "%22", "WzFd", "W10")) {
            JsonNode problem = app.json("GET", "/api/v1/files/sample/search/quote-preview?offer=" + junk, null, 422);
            assertEquals("search-offer-invalid", problem.get("code").asText());
        }
    }

    @Test
    void agentsSearchPreviewAndCreateThroughMcp() throws Exception {
        quotes.countDown();
        JsonNode found = app.tool("folio_search_securities", "{\"query\":\"fonds\",\"limit\":5}").get("results");
        String key = null;
        for (JsonNode h : found) if (h.get("name").asText().equals("Testfonds")) key = h.get("key").asText();
        assertEquals(FUND, key);
        JsonNode hit = app.tool("folio_get_search_hit", "{\"fileId\":\"sample\",\"key\":\"" + key + "\"}").get("hit");
        assertEquals("FUND", hit.get("type").asText());
        String id = offer(hit, "USD");
        assertEquals(2, app.tool("folio_preview_quotes", "{\"fileId\":\"sample\",\"offer\":\"" + id + "\"}").get("priceCount").asInt());
        JsonNode created = app.tool("folio_apply_changes", "{\"fileId\":\"sample\",\"changes\":[{\"op\":\"instrument.createFromSearch\","
            + "\"input\":{\"offer\":\"" + id + "\"}}]}");
        assertEquals("A0TEST", created.get("results").get(0).get("result").get("security").get("wkn").asText());
    }
}
