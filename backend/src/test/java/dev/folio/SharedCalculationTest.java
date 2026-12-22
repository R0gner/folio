package dev.folio;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertInstanceOf;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertTrue;

import dev.folio.core.ErrorCode;
import dev.folio.core.PortfolioClientAdapter;
import dev.folio.core.model.CoreModels.OverviewReport;
import dev.folio.core.model.CoreModels.PerformanceReport;
import dev.folio.core.report.PeriodReports;
import dev.folio.service.CalculationService;
import dev.folio.service.ManagedPortfolio;
import dev.folio.service.PersistenceService;
import dev.folio.service.PortfolioRegistry;
import dev.folio.service.ServiceExceptions.InvalidQueryException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.BooleanSupplier;
import name.abuchen.portfolio.model.Account;
import name.abuchen.portfolio.model.AccountTransaction;
import name.abuchen.portfolio.model.Client;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.junit.jupiter.api.io.TempDir;

/** Overview and performance share one computation, also between requests that arrive while it is running. */
@Timeout(value = 60, threadMode = Timeout.ThreadMode.SEPARATE_THREAD)
class SharedCalculationTest {

    private static final String FILE = "sample";

    @TempDir
    Path tempDir;

    private final GatedAdapter adapter = new GatedAdapter();
    private final PersistenceService persistence = new PersistenceService(adapter, false, 7);
    private PortfolioRegistry registry;
    private CalculationService calc;

    /** Counts period computations; {@link #hold()} keeps them running (inside the read lock) until released. */
    private static final class GatedAdapter extends PortfolioClientAdapter {
        final AtomicInteger computations = new AtomicInteger();
        volatile CountDownLatch gate = new CountDownLatch(0);
        volatile RuntimeException failure;

        void hold() {
            gate = new CountDownLatch(1);
        }

        void release() {
            gate.countDown();
        }

        @Override
        public PeriodReports computePeriodReports(String fileId, Client client, String filter,
                                                  LocalDate from, LocalDate to, String currency,
                                                  List<String> benchmarks) {
            computations.incrementAndGet();
            pass(gate);
            if (failure != null) throw failure;
            return super.computePeriodReports(fileId, client, filter, from, to, currency, benchmarks);
        }
    }

    /** A request on its own thread, so the test can see what that thread is waiting for. */
    private static final class Request<T> {
        final CompletableFuture<T> result = new CompletableFuture<>();
        final Thread thread;

        Request(java.util.concurrent.Callable<T> action) {
            thread = Thread.ofPlatform().daemon().start(() -> {
                try {
                    result.complete(action.call());
                } catch (Throwable e) {
                    result.completeExceptionally(e);
                }
            });
        }

        T get() throws Exception {
            return result.get(30, TimeUnit.SECONDS);
        }

        Throwable failure() {
            return result.handle((ok, e) -> e).orTimeout(30, TimeUnit.SECONDS).join();
        }

        /** Waiting for another request's computation (the only future a request joins). */
        boolean waitsForComputation() {
            return thread.getState() == Thread.State.WAITING && Arrays.stream(thread.getStackTrace())
                .anyMatch(f -> f.getClassName().equals(CompletableFuture.class.getName()) && f.getMethodName().equals("join"));
        }
    }

    @BeforeEach
    void start() throws Exception {
        Files.copy(TestApp.sampleFixture(), tempDir.resolve(FILE + ".xml"));
        registry = new PortfolioRegistry(tempDir, adapter, Map.of());
        registry.scanDirectory();
        calc = new CalculationService(registry, adapter);
    }

    @AfterEach
    void stop() {
        adapter.release();
        registry.close();
    }

    @Test
    void overviewAndPerformanceOfOneSelectionAreComputedOnce() {
        OverviewReport overview = calc.getOverview(FILE, "all", null, null, null);
        PerformanceReport performance = calc.getPerformance(FILE, "all", null, null, null, List.of());
        assertEquals(1, adapter.computations.get());
        assertEquals(overview.kpis().ttwror(), performance.kpis().ttwror());

        calc.getPerformance(FILE, "all", LocalDate.of(2020, 1, 1), null, null, List.of());
        assertEquals(2, adapter.computations.get(), "another period is another computation");
    }

    @Test
    void parallelIdenticalRequestsWaitForOneComputation() throws Exception {
        adapter.hold();
        List<Request<OverviewReport>> overviews = new ArrayList<>();
        List<Request<PerformanceReport>> performances = new ArrayList<>();
        overviews.add(overview());
        await("the first request computes", () -> adapter.computations.get() == 1);
        for (int i = 0; i < 4; i++) {
            overviews.add(overview());
            performances.add(performance());
        }
        await("all others wait for it", () -> overviews.stream().skip(1).allMatch(Request::waitsForComputation)
            && performances.stream().allMatch(Request::waitsForComputation));

        adapter.release();
        for (Request<OverviewReport> r : overviews) assertSame(overviews.get(0).get(), r.get());
        for (Request<PerformanceReport> r : performances) assertSame(performances.get(0).get(), r.get());
        assertEquals(1, adapter.computations.get());
    }

    @Test
    void aFailureReachesTheWaitingRequestsAndIsNotKept() throws Exception {
        adapter.failure = new IllegalStateException("boom");
        adapter.hold();
        Request<OverviewReport> computing = overview();
        await("computation runs", () -> adapter.computations.get() == 1);
        Request<PerformanceReport> waiting = performance();
        await("second request waits", waiting::waitsForComputation);

        adapter.release();
        assertSame(adapter.failure, computing.failure());
        assertSame(adapter.failure, waiting.failure(), "the original exception, not a CompletionException");

        adapter.failure = null;
        assertTrue(calc.getOverview(FILE, "all", null, null, null).kpis().totalValue() > 0);
        assertEquals(2, adapter.computations.get(), "computed again after the failure");
    }

    @Test
    void waitingRequestsGetTheErrorCodeOfAnInvalidFilter() {
        adapter.hold();
        Request<OverviewReport> computing = new Request<>(() -> calc.getOverview(FILE, "gone", null, null, null));
        await("computation runs", () -> adapter.computations.get() == 1);
        Request<OverviewReport> waiting = new Request<>(() -> calc.getOverview(FILE, "gone", null, null, null));
        await("second request waits", waiting::waitsForComputation);

        adapter.release();
        for (Request<OverviewReport> r : List.of(computing, waiting)) {
            InvalidQueryException e = assertInstanceOf(InvalidQueryException.class, r.failure());
            assertEquals(ErrorCode.FILTER_NOT_FOUND, e.code());
            assertEquals(Map.of("uuid", "gone"), e.params());
        }
    }

    /** A writer queued behind the computation blocks new readers, but not requests that join the computation. */
    @Test
    void aWriteQueuedBehindAComputationNeitherDeadlocksNorServesOldNumbers() throws Exception {
        ManagedPortfolio managed = registry.require(FILE);
        adapter.hold();
        Request<OverviewReport> computing = overview();
        await("computation runs", () -> adapter.computations.get() == 1);
        Request<Void> writer = new Request<>(() -> deposit(1000));
        await("writer queues", () -> managed.lock().hasQueuedThread(writer.thread));
        Request<OverviewReport> joining = overview();
        await("identical request joins", joining::waitsForComputation);

        adapter.release();
        double before = computing.get().kpis().totalValue();
        assertEquals(before, joining.get().kpis().totalValue());
        writer.get();
        assertEquals(1, adapter.computations.get());

        assertEquals(before + 1000, calc.getOverview(FILE, "all", null, null, null).kpis().totalValue(), 0.01);
        assertEquals(2, adapter.computations.get(), "the new revision is computed anew");
    }

    /** The computing request itself waits for a writer, which clears the cache while still holding the lock. */
    @Test
    void requestsArrivingDuringAWriteAreAnsweredAfterIt() throws Exception {
        double before = calc.getOverview(FILE, "all", null, null, null).kpis().totalValue();
        calc.invalidateAll();
        ManagedPortfolio managed = registry.require(FILE);
        CountDownLatch writing = new CountDownLatch(1);
        CountDownLatch finish = new CountDownLatch(1);
        Request<Void> writer = new Request<>(() -> registry.writeLocked(FILE, m -> {
            writing.countDown();
            pass(finish);
            return depositUnderLock(m, 1000);
        }));
        pass(writing);
        Request<OverviewReport> computing = overview();
        await("request queues behind the writer", () -> managed.lock().hasQueuedThread(computing.thread));
        Request<PerformanceReport> joining = performance();
        await("identical request joins", joining::waitsForComputation);

        finish.countDown();
        writer.get();
        assertEquals(before + 1000, computing.get().kpis().totalValue(), 0.01);
        assertEquals(before + 1000, joining.get().kpis().endValue(), 0.01);
        assertEquals(before + 1000, calc.getOverview(FILE, "all", null, null, null).kpis().totalValue(), 0.01);
    }

    private Request<OverviewReport> overview() {
        return new Request<>(() -> calc.getOverview(FILE, "all", null, null, null));
    }

    private Request<PerformanceReport> performance() {
        return new Request<>(() -> calc.getPerformance(FILE, "all", null, null, null, List.of()));
    }

    private Void deposit(int amount) throws Exception {
        return registry.writeLocked(FILE, managed -> depositUnderLock(managed, amount));
    }

    /** Books a deposit the way a write does: change, save (new revision), clear the caches, all under the lock. */
    private Void depositUnderLock(ManagedPortfolio managed, int amount) throws java.io.IOException {
        Account account = managed.client().getAccounts().stream()
            .filter(a -> "EUR".equals(a.getCurrencyCode())).findFirst().orElseThrow();
        account.addTransaction(new AccountTransaction(LocalDateTime.of(2021, 1, 4, 0, 0), "EUR", amount * 100L, null,
            AccountTransaction.Type.DEPOSIT));
        persistence.saveAtomically(managed);
        calc.invalidateAll();
        return null;
    }

    private static void pass(CountDownLatch latch) {
        try {
            assertTrue(latch.await(30, TimeUnit.SECONDS), "latch released");
        } catch (InterruptedException e) {
            throw new AssertionError(e);
        }
    }

    private static void await(String what, BooleanSupplier condition) {
        assertTrue(Poll.until(condition, Duration.ofSeconds(30)), what);
    }
}
