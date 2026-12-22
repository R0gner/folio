package dev.folio;

import static dev.folio.StubQuoteFeed.closes;
import static dev.folio.StubQuoteFeed.quote;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import dev.folio.StubQuoteFeed.Script;
import dev.folio.core.PortfolioClientAdapter;
import dev.folio.core.QuoteRefresh;
import dev.folio.core.model.CoreModels.QuoteRefreshCoreResult;
import dev.folio.service.CalculationService;
import dev.folio.service.ExchangeRateService;
import dev.folio.service.QuoteUpdateService;
import java.io.IOException;
import java.nio.file.Path;
import java.text.MessageFormat;
import java.time.Duration;
import java.time.LocalDate;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.stream.IntStream;
import name.abuchen.portfolio.Messages;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.LatestSecurityPrice;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.model.SecurityPrice;
import name.abuchen.portfolio.model.SecurityProperty;
import name.abuchen.portfolio.money.Values;
import name.abuchen.portfolio.online.Factory;
import name.abuchen.portfolio.online.QuoteFeedData;
import name.abuchen.portfolio.online.RateLimitExceededException;
import name.abuchen.portfolio.util.WebAccess.WebAccessException;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;

/** A refresh asks several sources at once, and only the thread that started it writes to the file's model. */
class QuoteRefreshParallelTest {

    private static final LocalDate TODAY = LocalDate.now();
    private static final SecurityPrice STORED = new SecurityPrice(TODAY.minusDays(1), Values.Quote.factorize(100));
    private static final SecurityPrice NEW = new SecurityPrice(TODAY, Values.Quote.factorize(105));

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

    // ---- what runs at the same time ------------------------------------------------------------

    @Test
    void differentSourcesAreAskedAtTheSameTime() {
        Security first = share("FIRST", "one.example");
        first.setLatestFeed(StubQuoteFeed.ID);
        first.setLatestFeedURL("https://two.example/latest");
        Client client = client(first, share("SECOND", "three.example"));
        CountDownLatch allOpen = new CountDownLatch(3);
        Set<String> open = ConcurrentHashMap.newKeySet();
        StubQuoteFeed.listen((security, source) -> {
            if (open.add(source)) allOpen.countDown();
            await(allOpen);
        });

        assertEquals(2, refresh(client).updatedSecurities());
    }

    /** The sources are the grouping criteria of PP's own feeds, so a PP update that renames one shows up here. */
    @ParameterizedTest
    @CsvSource({"YAHOO,4", "YAHOO-ADJUSTEDCLOSE,4", "PP,4", "COINGECKO,1", "FINNHUB-CANDLE,1", "EODHISTORICALDATA,1"})
    void aSourceIsNeverAskedMoreOftenAtOnceThanItsLimit(String feedId, int limit) {
        String source = Factory.getQuoteFeedProvider(feedId).getGroupingCriterion(new Security());
        Security[] shares = shares(5, i -> source);
        Load load = new Load(limit);
        StubQuoteFeed.listen(load);

        assertEquals(5, refresh(client(shares)).updatedSecurities());
        assertEquals(limit, load.most.get());
        assertEquals(10, load.requests.get());
    }

    @Test
    void atMostTenSourcesAreAskedAtOnce() {
        Load load = new Load(10);
        StubQuoteFeed.listen(load);
        assertEquals(13, refresh(client(shares(13, i -> "host" + i + ".example"))).updatedSecurities());
        assertEquals(10, load.most.get());
    }

    // ---- the model -----------------------------------------------------------------------------

    @Test
    void feedThreadsGetACopyAndTheAnswersAreStoredByTheCallingThreadAfterwards() {
        Security[] shares = shares(6, i -> i % 2 == 0 ? "finance.yahoo.com" : "page.example");
        Client client = client(shares);
        Thread caller = Thread.currentThread();
        List<String> violations = new CopyOnWriteArrayList<>();
        StubQuoteFeed.listen((security, source) -> {
            if (Thread.currentThread() == caller) violations.add("asked by the calling thread");
            for (Security s : shares) {
                if (s == security) violations.add("the feed got the file's own security");
                if (!s.getPrices().equals(List.of(STORED)) || s.getLatest() != null) {
                    violations.add(s.getName() + " changed while feeds were asked");
                }
            }
            // whatever a feed does to its security stays without effect
            security.setName("changed by the feed");
            security.removeAllPrices();
            security.setLatest(new LatestSecurityPrice(TODAY, 1));
            security.setPropertyValue(SecurityProperty.Type.FEED, "CHANGED", "by the feed");
        });

        assertEquals(6, refresh(client).updatedSecurities());
        assertEquals(List.of(), violations);
        for (int i = 0; i < shares.length; i++) {
            assertEquals("S" + i, shares[i].getName());
            assertEquals(List.of(STORED, NEW), shares[i].getPrices());
            assertEquals(quote(TODAY, 105), shares[i].getLatest());
            assertEquals(Optional.empty(), shares[i].getPropertyValue(SecurityProperty.Type.FEED, "CHANGED"));
        }
    }

    @Test
    void theResultFollowsTheOrderOfTheSecuritiesNotOfTheAnswers() {
        Client client = client(share("SLOW", "slow.example"), share("FAST", "fast.example"), share("OK", "fast.example"));
        CountDownLatch fastDone = new CountDownLatch(4);
        StubQuoteFeed.listen((security, source) -> {
            if (source.equals("slow.example")) await(fastDone);
            else fastDone.countDown();
        });
        for (String ticker : List.of("SLOW", "FAST")) {
            StubQuoteFeed.script(ticker, Script.merge(QuoteFeedData.withError(new IOException("no closes")), null)
                .withLatest(() -> {
                    throw new IllegalStateException("no latest");
                }));
        }

        QuoteRefreshCoreResult result = refresh(client);
        assertEquals(List.of("SLOW: no closes", "SLOW: no latest", "FAST: no closes", "FAST: no latest"), result.errors());
        assertEquals(List.of("SLOW", "SLOW", "FAST", "FAST"), result.failures().stream().map(f -> f.securityName()).toList());
        assertEquals(1, result.updatedSecurities());
        assertEquals(2, result.failedSecurities());
    }

    // ---- rate limits ---------------------------------------------------------------------------

    /** PP's feeds report a rate limit with their own exception or, like Yahoo, as an HTTP error in the answer. */
    @ParameterizedTest
    @ValueSource(strings = {"exception", "http 429"})
    void aSourceThatReportsItsRateLimitIsNotAskedAgain(String how) {
        Client client = client(share("A", "limited.example"), share("OTHER-1", "other.example"),
            share("B", "limited.example"), share("C", "limited.example"), share("OTHER-2", "other.example"));
        AtomicInteger limited = new AtomicInteger();
        StubQuoteFeed.listen((security, source) -> {
            if (source.equals("limited.example")) limited.incrementAndGet();
        });
        StubQuoteFeed.script("B", Script.merge(null, null).withCloses(() -> {
            if (how.equals("exception")) throw new RateLimitExceededException(Duration.ofMinutes(1), "limit reached");
            return QuoteFeedData.withError(new IOException("limit reached",
                new WebAccessException("429", 429, List.of(), "")));
        }));

        QuoteRefreshCoreResult result = refresh(client);
        assertEquals(3, limited.get(), "both requests of A, the first of B");
        assertEquals(3, result.updatedSecurities());
        assertEquals(2, result.failedSecurities());
        assertEquals(0, result.skippedSecurities());
        String notAsked = MessageFormat.format(Messages.MsgRateLimitExceeded, "Folio test stub");
        assertEquals(List.of("B: limit reached", "B: " + notAsked, "C: " + notAsked), result.errors());
    }

    @Test
    void anyOtherFailureConcernsOneSecurityOnly() {
        Client client = client(share("A", "page.example"), share("B", "page.example"));
        StubQuoteFeed.script("A", Script.merge(QuoteFeedData.withError(new IOException("broken",
            new WebAccessException("500", 500, List.of(), ""))), null));
        QuoteRefreshCoreResult result = refresh(client);
        assertEquals(List.of("A: broken"), result.errors());
        assertEquals(1, result.updatedSecurities());
    }

    // ---- exchange rates ------------------------------------------------------------------------

    @Test
    void theExchangeRatesLoadMeanwhileAndTheirFailureIsHarmless(@TempDir Path dir) throws Exception {
        Client client = client(share("SHARE", "page.example"));
        client.setBaseCurrency("EUR");
        new PortfolioClientAdapter().saveNew(client, dir.resolve("quotes.portfolio"), false);
        CountDownLatch ratesLoading = new CountDownLatch(1);
        AtomicBoolean returned = new AtomicBoolean();
        AtomicBoolean waitedFor = new AtomicBoolean();
        StubQuoteFeed.listen((security, source) -> await(ratesLoading));

        try (TestApp app = TestApp.startEmpty(dir)) {
            long before = app.registry.require("quotes").revision();
            Thread caller = Thread.currentThread();
            app.quotes().setExchangeRates(new ExchangeRateService(dir, new CalculationService(null, null), false, 22) {
                @Override
                public void update() throws IOException {
                    ratesLoading.countDown();
                    // Slower than the quotes: they are saved and the file is free, only the caller still waits.
                    Poll.until(() -> returned.get() || app.registry.require("quotes").revision() > before
                        && !app.registry.require("quotes").lock().isWriteLocked() && waits(caller), Duration.ofSeconds(10));
                    waitedFor.set(!returned.get());
                    throw new IOException("ECB unreachable");
                }
            });
            QuoteUpdateService.QuoteRefreshResult result = app.quotes().refreshFile("quotes");
            returned.set(true);
            assertTrue(waitedFor.get(), "returned before the exchange rates were done");
            assertTrue(result.saved(), result.toString());
            assertEquals(List.of(), result.errors());
            assertEquals(before + 1, app.registry.require("quotes").revision());
        }
    }

    // ---- helpers -------------------------------------------------------------------------------

    /**
     * Records the most requests that were ever open at once. The first ones stay open until {@code limit} of them are
     * and no thread is still about to send another one, so a request above the limit is always seen.
     */
    private static final class Load implements StubQuoteFeed.Listener {
        final AtomicInteger requests = new AtomicInteger();
        final AtomicInteger most = new AtomicInteger();
        private final AtomicInteger open = new AtomicInteger();
        private final CountDownLatch full = new CountDownLatch(1);
        private final int limit;

        Load(int limit) {
            this.limit = limit;
        }

        @Override
        public void asked(Security security, String source) {
            most.accumulateAndGet(open.incrementAndGet(), Math::max);
            if (requests.incrementAndGet() == limit) {
                Poll.until(Load::otherSendersWait, Duration.ofSeconds(10));
                full.countDown();
            }
            await(full);
            open.decrementAndGet();
        }

        private static boolean otherSendersWait() {
            Thread self = Thread.currentThread();
            return Thread.getAllStackTraces().keySet().stream()
                .filter(t -> t != self && t.getName().equals(self.getName())).allMatch(QuoteRefreshParallelTest::waits);
        }
    }

    private static boolean waits(Thread thread) {
        return thread.getState() == Thread.State.WAITING || thread.getState() == Thread.State.TIMED_WAITING;
    }

    private static void await(CountDownLatch latch) {
        try {
            assertTrue(latch.await(10, TimeUnit.SECONDS), "the other requests were not sent at the same time");
        } catch (InterruptedException e) {
            throw new AssertionError(e);
        }
    }

    private static QuoteRefreshCoreResult refresh(Client client) {
        QuoteRefresh refresh = QuoteRefresh.plan(client, s -> true, feedId -> true);
        refresh.send();
        return refresh.store(client);
    }

    private interface SourceOf {
        String share(int index);
    }

    private static Security[] shares(int count, SourceOf source) {
        return IntStream.range(0, count).mapToObj(i -> share("S" + i, source.share(i))).toArray(Security[]::new);
    }

    /** A security on the stub feed with yesterday's close; the feed knows today's close and latest quote. */
    private static Security share(String ticker, String source) {
        Security s = new Security(ticker, "EUR");
        s.setTickerSymbol(ticker);
        s.setFeed(StubQuoteFeed.ID);
        s.setFeedURL("https://" + source + "/" + ticker);
        s.addPrice(STORED);
        StubQuoteFeed.script(ticker, Script.merge(closes(quote(TODAY, 105)), quote(TODAY, 105)));
        return s;
    }

    private static Client client(Security... securities) {
        Client client = new Client();
        for (Security s : securities) client.addSecurity(s);
        return client;
    }
}
