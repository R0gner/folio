package dev.folio.service;

import dev.folio.core.ErrorCode;
import dev.folio.core.PortfolioClientAdapter;
import dev.folio.core.model.CoreModels.QuoteRefreshCoreResult;
import dev.folio.core.model.ChangeModels.ChangesetResponse;
import dev.folio.core.ops.OpOutcome;
import dev.folio.core.ops.Operation;
import dev.folio.service.ServiceExceptions.ReadOnlyException;
import java.io.IOException;
import java.nio.file.Files;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.time.ZonedDateTime;
import java.util.List;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import name.abuchen.portfolio.model.Client;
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

    /**
     * Manual refreshes run through the executor (pre-write snapshot + audit, #125); the scheduled refresh
     * saves directly and only writes an audit entry, so it never fills the snapshot slots.
     */
    public void setMutations(MutationExecutor mutations, AuditLogService auditLog) {
        this.mutations = mutations;
        this.auditLog = auditLog;
    }

    /** Credentials gate: feeds without key/login are skipped, failures feed the notices. */
    public void setQuoteSources(QuoteSourceService quoteSources) {
        this.quoteSources = quoteSources;
    }

    /** Quote refreshes also refresh ECB rates, so new prices are never converted with stale rates. */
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

        ZonedDateTime now = ZonedDateTime.now(ZoneOffset.UTC);
        ZonedDateTime nextRun = now.withHour(scheduleHourUtc).withMinute(0).withSecond(0).withNano(0);
        if (!nextRun.isAfter(now)) {
            nextRun = nextRun.plusDays(1);
        }
        long initialDelaySeconds = Duration.between(now, nextRun).getSeconds();
        long periodSeconds = TimeUnit.DAYS.toSeconds(1);

        scheduler.scheduleAtFixedRate(this::refreshAllSafe, initialDelaySeconds, periodSeconds, TimeUnit.SECONDS);
        log.info("Scheduled nightly EoD quote refresh at {}:00 UTC (next run in {} min)",
            scheduleHourUtc, initialDelaySeconds / 60);
    }

    private void refreshAllSafe() {
        for (PortfolioRegistry.FileSummary file : registry.listFiles()) {
            try {
                QuoteRefreshResult result = refreshScheduled(file.id());
                log.info("Nightly quote refresh for '{}': updated={}, failed={}, saved={}",
                    file.id(), result.updatedSecurities(), result.failedSecurities(), result.saved());
            } catch (Exception e) {
                log.warn("Nightly quote refresh failed for '{}': {}", file.id(), e.getMessage());
                if (e instanceof RuntimeException) dev.folio.core.ErrorReporter.report("Nightly quote refresh", e);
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
        updateExchangeRates();
        Operation<AllSecurities> op = Operation.of("quotes.refresh", "Download quotes of every security.",
            AllSecurities.class, "QUOTES_REFRESHED", (client, in, ctx) -> {
                // The preview cannot know what the feeds return; the commit decides whether anything is saved.
                if (ctx.preview()) return OpOutcome.changed(null, null, "Refresh quotes");
                QuoteRefreshCoreResult core = fetch(fileId, client);
                String summary = summary(core);
                OpOutcome out = core.updatedSecurities() > 0 ? OpOutcome.changed(null, core, summary)
                    : OpOutcome.unchanged(null, core, summary);
                return out.withCount(core.updatedSecurities());
            });
        ChangesetResponse response = mutations.executeOne(fileId, op, new AllSecurities(), false,
            source == null || source.isBlank() ? "api" : source);
        QuoteRefreshCoreResult core = (QuoteRefreshCoreResult) response.results().get(0).result();
        return result(fileId, response.revision(), core, response.changed(), start);
    }

    /** The nightly refresh: saves directly (the daily backup is its restore point) and writes an audit entry. */
    private QuoteRefreshResult refreshScheduled(String fileId) throws IOException {
        requireWritable();
        long start = System.currentTimeMillis();
        updateExchangeRates();
        return registry.writeLocked(fileId, managed -> {
            // Fix #8: Verify optimistic guard before mutating, and rollback/poison if save fails
            persistence.verifyOptimisticGuard(managed);
            QuoteRefreshCoreResult coreResult = fetch(fileId, managed.client());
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
                    auditLog.append(fileId, "QUOTES_REFRESHED", summary, null, List.of(), "scheduler",
                        List.of("quotes.refresh"), List.of(new AuditLogService.ChangeDetail("quotes.refresh", null,
                            List.of(), coreResult.updatedSecurities(), summary)));
                }
            }
            return result(fileId, managed.revision(), coreResult, saved, start);
        });
    }

    private void requireWritable() {
        if (readOnly) {
            throw new ReadOnlyException(ErrorCode.READ_ONLY, java.util.Map.of(), "Folio is running in read-only mode (FOLIO_READ_ONLY=true).");
        }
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

    private QuoteRefreshCoreResult fetch(String fileId, Client client) {
        QuoteRefreshCoreResult coreResult = quoteSources == null
            ? adapter.refreshQuotes(client)
            : adapter.refreshQuotes(client, quoteSources::feedReady);
        if (quoteSources != null) {
            quoteSources.recordRefresh(fileId, coreResult.failures());
        }
        return coreResult;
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
        if (scheduler != null) {
            scheduler.shutdownNow();
        }
    }
}
