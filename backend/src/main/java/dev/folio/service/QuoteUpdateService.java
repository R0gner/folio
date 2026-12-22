package dev.folio.service;

import dev.folio.core.CodedException;
import dev.folio.core.ErrorCode;
import dev.folio.core.ErrorReporter;
import dev.folio.core.PortfolioClientAdapter;
import dev.folio.core.QuoteRefresh;
import dev.folio.core.QuoteSourceCatalog;
import dev.folio.core.QuoteStatus;
import dev.folio.core.QuoteStatus.LastRefresh;
import dev.folio.core.QuoteStatus.QuoteStatusReport;
import dev.folio.core.QuoteStatus.SecurityQuoteStatus;
import dev.folio.core.model.ChangeModels.ChangesetResponse;
import dev.folio.core.model.CoreModels.QuoteFailure;
import dev.folio.core.model.CoreModels.QuoteRefreshCoreResult;
import dev.folio.core.model.Nullable;
import dev.folio.core.ops.OpOutcome;
import dev.folio.core.ops.Operation;
import dev.folio.service.ServiceExceptions.ReadOnlyException;
import java.io.IOException;
import java.nio.file.Files;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.time.ZonedDateTime;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executors;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.locks.Lock;
import java.util.concurrent.locks.ReentrantLock;
import java.util.stream.Collectors;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.Security;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * Coordinates End-of-Day quote updates across registered portfolios (on-demand and optional nightly schedule).
 */
public class QuoteUpdateService implements AutoCloseable {

    private static final Logger log = LoggerFactory.getLogger(QuoteUpdateService.class);

    public record QuoteRefreshResult(
        String fileId,
        long revision,
        int updatedSecurities,
        int failedSecurities,
        int skippedSecurities,
        boolean saved,
        long durationMs,
        List<String> errors,
        /** With a quote source that was not asked because it has no API key / login in Folio (see notices). */
        int missingCredentials
    ) {}

    private final PortfolioRegistry registry;
    private final PortfolioClientAdapter adapter;
    private final PersistenceService persistence;
    private final boolean schedulerEnabled;
    private final int scheduleHourUtc;
    private final boolean readOnly;
    private ScheduledExecutorService scheduler;
    private ExchangeRateService exchangeRates;
    private QuoteSourceService quoteSources;
    private MutationExecutor mutations;
    private AuditLogService auditLog;
    private final Map<String, Lock> refreshing = new ConcurrentHashMap<>();

    /** Loads quotes of new securities one after the other; more than this waits for the nightly refresh. */
    private final ThreadPoolExecutor loader = new ThreadPoolExecutor(1, 1, 30, TimeUnit.SECONDS,
        new LinkedBlockingQueue<>(200), r -> {
            Thread t = new Thread(r, "folio-quote-load");
            t.setDaemon(true);
            return t;
        }, new ThreadPoolExecutor.DiscardPolicy());

    /**
     * Manual refreshes run through the executor (pre-write snapshot + audit, #125); the scheduled refresh and
     * the first quotes of a new security save directly and only write an audit entry, so they never fill the
     * snapshot slots.
     */
    public void setMutations(MutationExecutor mutations, AuditLogService auditLog) {
        this.mutations = mutations;
        this.auditLog = auditLog;
        mutations.setQuoteLoader(this::loadInBackground);
    }

    /** Credentials gate: feeds without key/login are skipped, failures feed the notices. */
    public void setQuoteSources(QuoteSourceService quoteSources) {
        this.quoteSources = quoteSources;
    }

    /** Quote refreshes also load the ECB rates and end when both are there, so new prices never meet stale rates. */
    public void setExchangeRates(ExchangeRateService exchangeRates) {
        this.exchangeRates = exchangeRates;
    }

    public QuoteUpdateService(PortfolioRegistry registry, PortfolioClientAdapter adapter,
                              PersistenceService persistence, boolean schedulerEnabled, int scheduleHourUtc) {
        this(registry, adapter, persistence, schedulerEnabled, scheduleHourUtc, false);
    }

    public QuoteUpdateService(PortfolioRegistry registry, PortfolioClientAdapter adapter,
                              PersistenceService persistence, boolean schedulerEnabled, int scheduleHourUtc,
                              boolean readOnly) {
        this.registry = registry;
        this.adapter = adapter;
        this.persistence = persistence;
        this.schedulerEnabled = schedulerEnabled;
        this.scheduleHourUtc = Math.max(0, Math.min(23, scheduleHourUtc));
        this.readOnly = readOnly;
        loader.allowCoreThreadTimeOut(true);
    }

    public void startScheduler() {
        // Fix #8: Never start nightly disk-writing quote scheduler when FOLIO_READ_ONLY=true
        if (!schedulerEnabled || readOnly) {
            return;
        }
        this.scheduler = Executors.newSingleThreadScheduledExecutor(r -> {
            Thread t = new Thread(r, "folio-eod-quote-scheduler");
            t.setDaemon(true);
            return t;
        });

        Instant now = Instant.now();
        long initialDelaySeconds = Duration.between(now, nextRun(now)).getSeconds();
        long periodSeconds = TimeUnit.DAYS.toSeconds(1);

        scheduler.scheduleAtFixedRate(this::refreshAllSafe, initialDelaySeconds, periodSeconds, TimeUnit.SECONDS);
        log.info("Scheduled nightly EoD quote refresh at {}:00 UTC (next run in {} min)",
            scheduleHourUtc, initialDelaySeconds / 60);
    }

    private Instant nextRun(Instant after) {
        ZonedDateTime now = after.atZone(ZoneOffset.UTC);
        ZonedDateTime next = now.withHour(scheduleHourUtc).withMinute(0).withSecond(0).withNano(0);
        return (next.isAfter(now) ? next : next.plusDays(1)).toInstant();
    }

    /** Where the closing prices of a file come from, whether they arrive, and when they are loaded. */
    public QuoteStatusReport status(String fileId) {
        Map<String, QuoteFailure> failures = new HashMap<>();
        if (quoteSources != null) {
            quoteSources.lastRefreshFailures().getOrDefault(fileId, List.of()).forEach(f -> failures.putIfAbsent(f.securityUuid() + "/" + f.feedId(), f));
        }
        LocalDate today = LocalDate.now();
        List<SecurityQuoteStatus> securities = registry.readLocked(fileId, managed -> {
            Set<Security> used = QuoteStatus.used(managed.client(), today);
            return managed.client().getSecurities().stream().filter(s -> !s.isRetired()).map(s -> {
                // A failure of a feed the security no longer uses says nothing.
                QuoteFailure failure = failures.get(s.getUUID() + "/" + s.getFeed());
                return QuoteStatus.of(s, used.contains(s), feed -> quoteSources == null || quoteSources.feedReady(feed),
                    failure == null ? null : failure.message(), today);
            }).toList();
        });
        return new QuoteStatusReport(fileId, quoteSources == null ? null : quoteSources.lastRefresh(fileId).orElse(null),
            scheduler == null ? null : nextRun(Instant.now()), securities);
    }

    private void refreshAllSafe() {
        for (PortfolioRegistry.LockedFile file : registry.lockedFiles()) {
            log.info("Nightly quote refresh for '{}' skipped: the file is locked", file.id());
        }
        for (PortfolioRegistry.FileSummary file : registry.listFiles()) {
            try {
                QuoteRefreshResult result = refreshScheduled(file.id());
                log.info("Nightly quote refresh for '{}': updated={}, failed={}, saved={}",
                    file.id(), result.updatedSecurities(), result.failedSecurities(), result.saved());
            } catch (Exception e) {
                log.warn("Nightly quote refresh failed for '{}': {}", file.id(), e.getMessage());
                if (e instanceof RuntimeException) ErrorReporter.report("Nightly quote refresh", e);
            }
        }
    }

    /** Input of the internal (not catalogued) refresh operation: every security of the file. */
    private record AllSecurities() {}

    /** A refresh started by a user or agent: one changeset with snapshot and audit entry, nothing if no new quotes. */
    public QuoteRefreshResult refreshFile(String fileId) throws IOException {
        return refreshFile(fileId, null);
    }

    public QuoteRefreshResult refreshFile(String fileId, String source) throws IOException {
        requireWritable();
        if (mutations == null) {
            throw new IllegalStateException("Quote refresh is not wired to the MutationExecutor.");
        }
        long start = System.currentTimeMillis();
        Lock running = lockRefresh(fileId);
        CompletableFuture<Void> rates = loadExchangeRates();
        Operation<AllSecurities> op = Operation.of("quotes.refresh", "Download quotes of every security.",
            AllSecurities.class, "QUOTES_REFRESHED", (client, in, ctx) -> {
                Optional<QuoteRefresh> refresh = ctx.downloaded(() -> plan(client, null));
                // The preview cannot know what the feeds return; the commit decides whether anything is saved.
                if (refresh.isEmpty()) return OpOutcome.changed(null, null, "Refresh quotes");
                QuoteRefreshCoreResult core = store(fileId, refresh.get(), client, true);
                String summary = summary(core);
                OpOutcome out = core.updatedSecurities() > 0 ? OpOutcome.changed(null, core, summary)
                    : OpOutcome.unchanged(null, core, summary);
                return out.withCount(core.updatedSecurities());
            });
        ChangesetResponse response;
        try {
            response = mutations.executeOne(fileId, op, new AllSecurities(), false,
                source == null || source.isBlank() ? "api" : source);
        } finally {
            running.unlock();
            rates.join();
        }
        QuoteRefreshCoreResult core = (QuoteRefreshCoreResult) response.results().get(0).result();
        return result(fileId, response.revision(), core, response.changed(), start);
    }

    /** The nightly refresh of every security. */
    private QuoteRefreshResult refreshScheduled(String fileId) throws IOException {
        CompletableFuture<Void> rates = loadExchangeRates();
        try {
            return refreshWithoutSnapshot(fileId, "scheduler", null);
        } finally {
            rates.join();
        }
    }

    /**
     * Loads the quotes of securities that just got a feed. Nobody waits for it: the caller's change is saved, and
     * what fails here is reported in the notices and retried by the next refresh.
     */
    private void loadInBackground(String fileId, List<String> securityUuids) {
        loader.execute(() -> {
            try {
                load(fileId, Set.copyOf(securityUuids));
            } catch (Exception e) {
                log.warn("Loading quotes of new securities of '{}' failed: {}", fileId, QuoteSourceCatalog.redact(e.getMessage()));
                if (e instanceof RuntimeException && !(e instanceof CodedException)) ErrorReporter.report("Loading quotes of a new security", e);
            }
        });
    }

    private void load(String fileId, Set<String> securityUuids) throws IOException {
        updateExchangeRates();
        refreshWithoutSnapshot(fileId, "folio", securityUuids);
    }

    /**
     * Changes prices only: saved without snapshot (the daily backup is the restore point), with an audit entry.
     *
     * @param only null for every security of the file
     */
    private QuoteRefreshResult refreshWithoutSnapshot(String fileId, String source, @Nullable Set<String> only)
            throws IOException {
        long start = System.currentTimeMillis();
        Lock running = lockRefresh(fileId);
        try {
            QuoteRefresh refresh = registry.readLocked(fileId, managed -> plan(managed.client(), only));
            refresh.send();
            return registry.writeLocked(fileId, managed -> {
                // Fix #8: Verify optimistic guard before mutating, and rollback/poison if save fails
                persistence.verifyOptimisticGuard(managed);
                QuoteRefreshCoreResult coreResult = store(fileId, refresh, managed.client(), only == null);
                boolean saved = false;
                if (coreResult.updatedSecurities() > 0) {
                    try {
                        persistence.saveAtomically(managed);
                        saved = true;
                    } catch (IOException | RuntimeException e) {
                        rollbackFromDiskOrPoison(managed, e);
                        throw e;
                    }
                    if (auditLog != null) {
                        String summary = summary(coreResult);
                        auditLog.append(fileId, "QUOTES_REFRESHED", summary, null, List.of(), source,
                            List.of("quotes.refresh"), List.of(new AuditLogService.ChangeDetail("quotes.refresh", null,
                                List.of(), coreResult.updatedSecurities(), summary)));
                    }
                }
                return result(fileId, managed.revision(), coreResult, saved, start);
            });
        } finally {
            running.unlock();
        }
    }

    /** One refresh per file at a time, or the feeds would be asked twice for the same prices. Reads and edits go on. */
    private Lock lockRefresh(String fileId) {
        registry.require(fileId);
        Lock lock = refreshing.computeIfAbsent(fileId, id -> new ReentrantLock());
        lock.lock();
        return lock;
    }

    private void requireWritable() {
        if (readOnly) {
            throw new ReadOnlyException(ErrorCode.READ_ONLY, java.util.Map.of(), "Folio is running in read-only mode (FOLIO_READ_ONLY=true).");
        }
    }

    /**
     * Loads the ECB rates while the quotes are downloaded. Join it only after the file's lock is released, so a slow
     * ECB server never blocks the file.
     */
    private CompletableFuture<Void> loadExchangeRates() {
        return CompletableFuture.runAsync(this::updateExchangeRates,
            work -> Thread.ofPlatform().daemon().name("folio-refresh-fx-rates").start(work));
    }

    private void updateExchangeRates() {
        if (exchangeRates != null) {
            try {
                exchangeRates.update();
            } catch (Exception e) {
                log.warn("ECB exchange rate update during quote refresh failed: {}", e.getMessage());
            }
        }
    }

    private QuoteRefresh plan(Client client, @Nullable Set<String> only) {
        return QuoteRefresh.plan(client, s -> only == null || only.contains(s.getUUID()),
            quoteSources == null ? id -> true : quoteSources::feedReady);
    }

    private QuoteRefreshCoreResult store(String fileId, QuoteRefresh refresh, Client client, boolean full) {
        QuoteRefreshCoreResult core = refresh.store(client);
        if (quoteSources != null) {
            quoteSources.recordRefresh(fileId, refresh.covered(),
                client.getSecurities().stream().map(Security::getUUID).collect(Collectors.toSet()), core.failures(),
                full ? new LastRefresh(Instant.now(), core.updatedSecurities(), core.failedSecurities()) : null);
        }
        return core;
    }

    /** Audit text; a replaced series is named because it drops stored prices. */
    private static String summary(QuoteRefreshCoreResult core) {
        String summary = "Refreshed quotes of " + core.updatedSecurities() + " securities";
        return core.replacedSeries().isEmpty() ? summary
            : summary + "; replaced the price series of '" + String.join("', '", core.replacedSeries()) + "'";
    }

    private static QuoteRefreshResult result(String fileId, long revision, QuoteRefreshCoreResult core,
                                             boolean saved, long start) {
        return new QuoteRefreshResult(fileId, revision, core.updatedSecurities(), core.failedSecurities(),
            core.skippedSecurities(), saved, System.currentTimeMillis() - start, core.errors(),
            core.missingCredentials());
    }

    private void rollbackFromDiskOrPoison(ManagedPortfolio managed, Exception cause) {
        try {
            if (Files.isRegularFile(managed.path())) {
                // Hash BEFORE load to prevent lost-edit race (Fix #2a)
                Instant diskMtime = Files.getLastModifiedTime(managed.path()).toInstant();
                String diskSha = PersistenceService.computeSha256(managed.path());
                Client fresh = adapter.load(managed.path(), managed.password());
                // Changed while parsing: the parse may not match diskSha, so poison; the change's own
                // watch event reloads the file and clears it.
                if (PersistenceService.computeSha256(managed.path()).equals(diskSha)) {
                    managed.rollbackState(fresh, diskMtime, diskSha);
                    return;
                }
            }
        } catch (Exception rollbackErr) {
            log.error("Failed to rollback '{}' after quote refresh error: {}", managed.fileId(), rollbackErr.getMessage());
        }
        managed.poison("Failed to save quotes and could not reload clean state: " + cause.getMessage());
    }

    @Override
    public void close() {
        loader.shutdownNow();
        if (scheduler != null) {
            scheduler.shutdownNow();
        }
        try {
            // A save under way finishes: nothing writes to the data folder after this.
            loader.awaitTermination(5, TimeUnit.SECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }
}
