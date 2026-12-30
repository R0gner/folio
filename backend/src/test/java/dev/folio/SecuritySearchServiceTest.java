package dev.folio;

import static dev.folio.FakeSearch.BAYER;
import static dev.folio.FakeSearch.VWCE;
import static dev.folio.FakeSearch.http;
import static dev.folio.FakeSearch.pp;
import static dev.folio.FakeSearch.yahoo;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import dev.folio.FakeSearch.Source;
import dev.folio.core.ErrorCode;
import dev.folio.core.PortfolioClientAdapter;
import dev.folio.core.QuoteSourceCatalog;
import dev.folio.core.model.SearchModels.QuotePreview;
import dev.folio.core.model.SearchModels.SearchSource;
import dev.folio.core.model.SearchModels.SecurityHit;
import dev.folio.core.model.SearchModels.SecurityHitReport;
import dev.folio.core.model.SearchModels.SecuritySearchReport;
import dev.folio.core.search.Lookup;
import dev.folio.core.search.SecuritySource;
import dev.folio.service.NoticeService;
import dev.folio.service.PortfolioRegistry;
import dev.folio.service.QuoteSourceService;
import dev.folio.service.SecuritySearchService;
import dev.folio.service.SecuritySearchService.Timing;
import dev.folio.service.ServiceExceptions.PortfolioNotFoundException;
import dev.folio.service.ServiceExceptions.ServiceUnavailableException;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.PrintStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;
import name.abuchen.portfolio.PortfolioLog;
import name.abuchen.portfolio.online.impl.FinnhubQuoteFeed;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.junit.jupiter.api.io.TempDir;

/** The search sources are asked side by side: one that is slow, broken or over its limit costs the others nothing. */
@Timeout(60)
class SecuritySearchServiceTest {

    private static final String FILE = "sample";
    private static final Timing PATIENT = new Timing(Duration.ofSeconds(30), Duration.ofSeconds(30));
    private static final Timing HASTY = new Timing(Duration.ofMillis(150), Duration.ofMillis(150));

    @TempDir
    Path tempDir;

    private final AtomicLong now = new AtomicLong();
    private final CountDownLatch release = new CountDownLatch(1);
    private final AtomicInteger downloads = new AtomicInteger();
    private PortfolioRegistry registry;
    private QuoteSourceService keys;
    private SecuritySearchService search;

    @BeforeEach
    void openFile() throws Exception {
        Files.copy(TestApp.sampleFixture(), tempDir.resolve("sample.xml"));
        registry = new PortfolioRegistry(tempDir, new PortfolioClientAdapter(), Map.of());
        registry.scanDirectory();
        keys = new QuoteSourceService(tempDir, null, registry);
        keys.start(false);
    }

    @AfterEach
    void close() {
        release.countDown();
        keys.clearKeys(FinnhubQuoteFeed.ID, null);
        if (search != null) search.close();
        keys.close();
        registry.close();
    }

    private void sources(Timing timing, SecuritySource... sources) {
        search = new SecuritySearchService(registry, keys, List.of(sources), timing, now::get, (id, offer, listing) -> {
            downloads.incrementAndGet();
            return new QuotePreview(id, listing.feed(), "ZAC", 0, null, null, List.of(), List.of());
        });
    }

    /** Answers only once the test says so. */
    private Source blocked(String id, FakeSearch.Item... hits) {
        return new Source(id, lookup -> {
            try {
                release.await();
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
            return List.of(hits);
        });
    }

    private SecuritySearchReport all(String query) {
        return search.search(FILE, query, 1000, 50);
    }

    private static Map<String, String> states(SecuritySearchReport r) {
        return states(r.sources());
    }

    private static Map<String, String> states(List<SearchSource> sources) {
        return sources.stream().collect(java.util.stream.Collectors.toMap(SearchSource::id, SearchSource::state));
    }

    @Test
    void aSlowSourceDoesNotHoldUpTheOthers() {
        sources(PATIENT, blocked("YAHOO", yahoo("Bayer AG", "BAYN.DE", "GER")).open(), Source.of("PP", FakeSearch.BAYER_AT_PP).open());

        SecuritySearchReport first = search.search(FILE, "bayer", 0, 50);
        assertEquals(Map.of("YAHOO", "PENDING", "PP", "DONE"), states(first));
        assertFalse(first.complete());
        assertEquals(1, first.answered());
        assertEquals(BAYER, first.results().get(0).isin());

        // The long poll returns as soon as the second source is there, not before.
        CompletableFuture<SecuritySearchReport> next = CompletableFuture.supplyAsync(() -> search.search(FILE, "bayer", 1, 50));
        assertFalse(next.isDone());
        release.countDown();
        SecuritySearchReport second = next.join();
        assertTrue(second.complete());
        assertEquals(2, second.answered());
        assertEquals(1, second.totalCount(), "Yahoo's row is the same security");
    }

    @Test
    void theFirstCallAnswersAtOnceWithWhatTheFileKnows() {
        sources(PATIENT, blocked("PP").open());
        SecuritySearchReport r = search.search(FILE, "IQQY", -1, 50);
        assertEquals(0, r.answered());
        assertFalse(r.complete());
        assertEquals("IQQY.DE", r.results().get(0).listings().get(0).ticker());
        assertNotNull(r.results().get(0).securityUuid());
    }

    @Test
    void anIsinTypedInGroupsIsThatIsin() {
        sources(PATIENT, blocked("PP").open());
        SecuritySearchReport r = search.search(FILE, " de00 0710 0000", -1, 50);
        assertEquals("DE0007100000", r.query());
        assertEquals("DE0007100000", r.results().get(0).isin());
    }

    @Test
    void aSourceThatDoesNotAnswerInTimeFailsAndItsLateAnswerServesTheNextSearch() {
        sources(HASTY, blocked("YAHOO", yahoo("Bayer AG", "BAYN.DE", "GER")).open(), Source.of("PP").open());
        SecuritySearchReport r = all("bayer");
        assertTrue(r.complete());
        assertEquals(Map.of("YAHOO", "FAILED", "PP", "DONE"), states(r));
        assertEquals(2, r.answered());

        release.countDown();
        assertTrue(Poll.until(() -> "DONE".equals(states(search.search(FILE, "bayer", -1, 50)).get("YAHOO")), Duration.ofSeconds(10)));
        assertEquals(1, all("bayer").totalCount());
    }

    @Test
    void aFailureIsNotRepeatedByEveryPoll() {
        Source broken = new Source("PP", lookup -> {
            throw http(500);
        });
        sources(PATIENT, broken.open());
        assertEquals("FAILED", states(all("bayer")).get("PP"));
        all("bayer");
        assertEquals(1, broken.asked.size());
        now.addAndGet(TimeUnit.SECONDS.toNanos(31));
        all("bayer");
        assertEquals(2, broken.asked.size());
    }

    @Test
    void aRateLimitPausesOnlyItsSource() {
        // PP's own provider hides the error: it logs it and returns an empty list.
        Source limited = new Source("PP", lookup -> {
            PortfolioLog.error(http(429));
            return List.of();
        });
        Source other = Source.of("YAHOO", yahoo("Bayer AG", "BAYN.DE", "GER"));
        sources(PATIENT, limited.open(), other.open());
        assertEquals(Map.of("PP", "PAUSED", "YAHOO", "DONE"), states(all("bayer")));

        assertEquals("PAUSED", states(all("siemens")).get("PP"));
        assertEquals(1, limited.asked.size(), "nothing is sent while paused");
        assertEquals(2, other.asked.size());
        assertTrue(all("siemens").complete());

        now.addAndGet(TimeUnit.SECONDS.toNanos(61));
        all("siemens");
        assertEquals(2, limited.asked.size());
    }

    /** Listening to PP's log must not undo the masking of what else PP prints there. */
    @Test
    void outsideASearchThePrintedErrorsOfPortfolioPerformanceStayMasked() {
        PrintStream out = System.out;
        ByteArrayOutputStream console = new ByteArrayOutputStream();
        QuoteSourceCatalog.apply("FINNHUB_API_KEY", "SECRET-abcd1234");
        try {
            System.setOut(new PrintStream(console, true, StandardCharsets.UTF_8));
            sources(PATIENT, new Source("PP", lookup -> {
                PortfolioLog.error(new IOException("found by the search: token=SECRET-abcd1234"));
                return List.of();
            }).open());
            assertEquals("FAILED", states(all("bayer")).get("PP"));
            PortfolioLog.error(new IOException("somewhere else: token=SECRET-abcd1234"));
        } finally {
            System.setOut(out);
            QuoteSourceCatalog.apply("FINNHUB_API_KEY", null);
        }
        String printed = console.toString(StandardCharsets.UTF_8);
        assertFalse(printed.contains("SECRET-abcd1234"), printed);
        assertTrue(printed.contains("somewhere else"), printed);
        assertFalse(printed.contains("found by the search"), "reported once, by the search: " + printed);
    }

    @Test
    void hiddenErrorsAreFailuresUnlessTheSourceFoundSomething() {
        Source half = new Source("YAHOO", lookup -> {
            PortfolioLog.error(http(500));
            return "bayer".equals(lookup.term()) ? List.of(yahoo("Bayer AG", "BAYN.DE", "GER")) : List.of();
        });
        sources(PATIENT, half.open());
        assertEquals("DONE", states(all("bayer")).get("YAHOO"));
        assertEquals("FAILED", states(all("siemens")).get("YAHOO"));
    }

    @Test
    void equalSearchesShareOneRequestAndItsAnswerForTenMinutes() {
        Source pp = blocked("PP", FakeSearch.BAYER_AT_PP);
        sources(PATIENT, pp.open());
        List<CompletableFuture<SecuritySearchReport>> users = java.util.stream.IntStream.range(0, 5)
            .mapToObj(i -> CompletableFuture.supplyAsync(() -> search.search(FILE, " bayer ", -1, 50))).toList();
        users.forEach(CompletableFuture::join);
        release.countDown();
        assertEquals(1, all("bayer").totalCount());
        assertEquals(1, pp.asked.size());

        now.addAndGet(TimeUnit.MINUTES.toNanos(11));
        all("bayer");
        assertEquals(2, pp.asked.size());
    }

    @Test
    void typingFastRunsTheNewestSearchesAndForgetsTheOldOnes() {
        Semaphore answers = new Semaphore(0);
        Source pp = new Source("PP", lookup -> {
            answers.acquireUninterruptibly();
            return List.of();
        });
        sources(PATIENT, pp.open());
        String text = "vanguard ftse all-world";
        for (int i = 1; i <= text.length(); i++) search.search(FILE, text.substring(0, i) + "|", -1, 50);
        assertTrue(Poll.until(() -> pp.asked.size() == 2, Duration.ofSeconds(10)));

        answers.release();
        assertTrue(Poll.until(() -> pp.asked.size() == 3, Duration.ofSeconds(10)));
        assertEquals(Lookup.text(text + "|"), pp.asked.get(2), "the newest runs next");
        answers.release(text.length());
        assertTrue(all("one more").complete());
        assertTrue(pp.asked.size() <= 11, "two running, eight waiting and the last one, but asked " + pp.asked);
    }

    @Test
    void aSourceWithoutItsKeyIsSkippedAndOneThatKeepsFailingWithAKeyIsNoticed() {
        Source finnhub = new Source(FinnhubQuoteFeed.ID, lookup -> {
            throw http(401);
        });
        sources(PATIENT, finnhub.keyed(), Source.of("PP").open());
        NoticeService notices = new NoticeService(keys);
        notices.setSearch(search);

        SecuritySearchReport skipped = all("bayer");
        assertEquals(Map.of(FinnhubQuoteFeed.ID, "SKIPPED", "PP", "DONE"), states(skipped));
        assertTrue(skipped.complete());
        assertEquals(1, skipped.answered());
        assertTrue(finnhub.asked.isEmpty());

        keys.setKeys(FinnhubQuoteFeed.ID, Map.of("FINNHUB_API_KEY", "test-key-1"), null);
        all("a");
        all("b");
        assertTrue(notices.list().notices().isEmpty(), "two failures may be chance");
        all("c");
        NoticeService.Notice notice = notices.list().notices().get(0);
        assertEquals("search-source-failed", notice.kind());
        assertEquals(FinnhubQuoteFeed.ID, notice.sourceId());
        assertEquals(3, notice.count());

        keys.setKeys(FinnhubQuoteFeed.ID, Map.of("FINNHUB_API_KEY", "test-key-2"), null);
        assertTrue(notices.list().notices().isEmpty(), "the new key has not failed yet");
    }

    @Test
    void theOffersFollowTheLoginAndTheStoredKeys() {
        FakeSearch.Item yahoo = yahoo("Apple Inc.", "AAPL", "NMS");
        FakeSearch.Item finnhub = new FakeSearch.Item("APPLE INC", "AAPL", null, null, "Common Stock", null, null,
            FinnhubQuoteFeed.ID, null, List.of());
        SecuritySource[] sources = {Source.of("X", finnhub).open(), Source.of("YAHOO", yahoo).open(),
            Source.of("PP", pp("APPLE INC", "US0378331005", "common stock", "AAPL USD XNAS")).open()};
        sources(PATIENT, sources);
        assertEquals(List.of("YAHOO READY", "PP NEEDS_LOGIN", FinnhubQuoteFeed.ID + " NEEDS_KEY"), offers("apple"));
        keys.setKeys(FinnhubQuoteFeed.ID, Map.of("FINNHUB_API_KEY", "test-key-1"), null);
        assertEquals(List.of("YAHOO READY", FinnhubQuoteFeed.ID + " READY", "PP NEEDS_LOGIN"), offers("apple"));

        search.close();
        keys = new QuoteSourceService(tempDir, null, registry) {
            @Override
            public boolean feedReady(String feedId) {
                return "PP".equals(feedId) || super.feedReady(feedId);
            }
        };
        keys.start(false);
        sources(PATIENT, sources);
        assertEquals(List.of("PP READY", "YAHOO READY", FinnhubQuoteFeed.ID + " READY"), offers("apple"));
    }

    private List<String> offers(String query) {
        return all(query).results().get(0).listings().get(0).offers().stream().map(o -> o.feed() + " " + o.state()).toList();
    }

    @Test
    void aHitIsCompletedByIsinAndThenByTheTickersOfItsListings() {
        // Yahoo does not find the ISIN, but the symbol of the listings PP names.
        Source pp = new Source("PP", lookup -> switch (lookup.kind()) {
            case ISIN, SYMBOL -> List.of(pp("VANG FTSE AW USDA", VWCE, "ETP", "VWRA.L USD XLON", "VWCE.DE EUR XETR"));
            default -> List.of();
        });
        Source yahoo = new Source("YAHOO", lookup -> lookup.equals(Lookup.symbol("VWCE"))
            ? List.of(yahoo("Vanguard FTSE All-World", "VWCE.DE", "GER"), yahoo("Something else", "VWCE.XX", "XXX")) : List.of());
        sources(PATIENT, pp.open(), yahoo.open());

        for (String key : List.of(VWCE, "t~VWCE.DE")) {
            SecurityHitReport report = search.describe(FILE, key);
            SecurityHit hit = report.hit();
            assertEquals(Map.of("PP", "DONE", "YAHOO", "DONE"), states(report.sources()));
            assertEquals(VWCE, hit.key());
            assertEquals("ETF", hit.type());
            assertEquals(List.of("VWCE.DE", "VWRA.L"), hit.listings().stream().map(l -> l.ticker()).toList());
            assertEquals(List.of("YAHOO", "PP"), hit.listings().get(0).offers().stream().map(o -> o.feed()).toList());
        }
    }

    /** Else the security would look as if no feed had quotes for it. */
    @Test
    void aHitNamesTheSourceThatDidNotAnswerToItsTickers() {
        Source yahoo = new Source("YAHOO", lookup -> {
            if (lookup.kind() == Lookup.Kind.SYMBOL) throw http(503);
            return List.of();
        });
        sources(PATIENT, Source.of("PP", pp("VANG FTSE AW USDA", VWCE, "ETP", "VWCE.DE EUR XETR")).open(), yahoo.open());
        SecurityHitReport report = search.describe(FILE, VWCE);
        assertEquals(List.of("PP"), report.hit().listings().get(0).offers().stream().map(o -> o.feed()).toList());
        assertEquals(Map.of("PP", "DONE", "YAHOO", "FAILED"), states(report.sources()));
    }

    @Test
    void anUnknownHitIsNotFoundButASilentSourceIsNotTakenForAnAnswer() {
        sources(PATIENT, Source.of("PP").open());
        assertEquals(ErrorCode.SEARCH_HIT_NOT_FOUND,
            assertThrows(PortfolioNotFoundException.class, () -> search.describe(FILE, VWCE)).code());
        assertThrows(PortfolioNotFoundException.class, () -> search.describe(FILE, "no key"));
        search.close();
        sources(PATIENT, new Source("PP", lookup -> {
            throw http(503);
        }).open());
        assertEquals(ErrorCode.SEARCH_SOURCE_UNAVAILABLE,
            assertThrows(ServiceUnavailableException.class, () -> search.describe(FILE, VWCE)).code());
    }

    @Test
    void aFeedThatStatesItsUnitIsAskedBeforeASecurityIsCreatedFromIt() {
        sources(PATIENT, Source.of("PP", pp("NASPERS", "ZAE000325783", "common stock", "NPN.JO ZAR XJSE")).open(),
            Source.of("YAHOO", yahoo("Naspers Ltd", "NPN.JO", "JNB")).open());
        var offers = all("naspers").results().get(0).listings().get(0).offers();
        String yahoo = offers.stream().filter(o -> o.feed().equals("YAHOO")).findFirst().orElseThrow().id();
        assertEquals("ZAC", search.resolve(yahoo, false).quoteCurrency(), "Yahoo delivers cents, whatever the listing says");
        assertEquals("ZAC", search.preview(FILE, yahoo).currency());
        assertEquals(1, downloads.get(), "the preview is reused");
        assertEquals("ZAR", search.resolve(yahoo, true).quoteCurrency(), "without the feed its unit does not matter");
        String pp = offers.stream().filter(o -> o.feed().equals("PP")).findFirst().orElseThrow().id();
        assertEquals("ZAR", search.resolve(pp, false).quoteCurrency());
        assertEquals(1, downloads.get());
    }

    @Test
    void everyKeyInTheResultsLeadsBackToItsHit() {
        sources(PATIENT, Source.of("YAHOO", yahoo("DAX", "^GDAXI", "GER"), yahoo("Gold", "GC=F", "CMX")).open(),
            new Source("COINGECKO", lookup -> List.of(FakeSearch.coin("bitcoin", "Bitcoin", "BTC"))).open());
        for (SecurityHit hit : all("d").results()) {
            assertTrue(hit.key().matches("[A-Za-z0-9._~-]+"), hit.key());
            SecurityHit described = search.describe(FILE, hit.key()).hit();
            assertEquals(hit.key(), described.key());
            assertEquals(hit.name(), described.name());
        }
    }

    @Test
    void theOlderSearchWaitsForAllAndNamesATickerThatFitsItsFeed() {
        sources(PATIENT, Source.of("PP", FakeSearch.BAYER_AT_PP).open(), Source.of("YAHOO", yahoo("Bayer AG", "BAYN.DE", "GER")).open());
        var r = search.searchAll("bayer", 1);
        assertEquals(1, r.totalCount());
        var hit = r.results().get(0);
        assertEquals(BAYER, hit.key());
        assertEquals(List.of("BAYZF", "BAYN.DE", "BAYN.SW", "BAYN.F"), hit.markets().stream().map(m -> m.ticker()).toList());
        assertEquals("BAYZF", hit.ticker());
        assertEquals("USD", hit.currency());
        assertEquals("PP", hit.feed());
        assertNull(hit.feedUrl());
    }
}
