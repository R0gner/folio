package dev.folio.service;

import dev.folio.core.ErrorCode;
import dev.folio.core.PortfolioClientAdapter;
import dev.folio.core.model.CoreModels.QuoteRefreshCoreResult;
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
        /** Skipped because their quote source has no API key / login in Folio (see notices). */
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
                QuoteRefreshResult result = refreshFile(file.id());
                log.info("Nightly quote refresh for '{}': updated={}, failed={}, saved={}",
                    file.id(), result.updatedSecurities(), result.failedSecurities(), result.saved());
            } catch (Exception e) {
                log.warn("Nightly quote refresh failed for '{}': {}", file.id(), e.getMessage());
                if (e instanceof RuntimeException) dev.folio.core.ErrorReporter.report("Nightly quote refresh", e);
            }
        }
    }

    public QuoteRefreshResult refreshFile(String fileId) throws IOException {
        if (readOnly) {
            throw new ReadOnlyException(ErrorCode.READ_ONLY, java.util.Map.of(), "Folio is running in read-only mode (FOLIO_READ_ONLY=true).");
        }
        long start = System.currentTimeMillis();
        if (exchangeRates != null) {
            try {
                exchangeRates.update();
            } catch (Exception e) {
                log.warn("ECB exchange rate update during quote refresh failed: {}", e.getMessage());
            }
        }
        return registry.writeLocked(fileId, managed -> {
            // Fix #8: Verify optimistic guard before mutating, and rollback/poison if save fails
            persistence.verifyOptimisticGuard(managed);
            QuoteRefreshCoreResult coreResult = quoteSources == null
                ? adapter.refreshQuotes(managed.client())
                : adapter.refreshQuotes(managed.client(), quoteSources::feedReady);
            if (quoteSources != null) {
                quoteSources.recordRefresh(fileId, coreResult.failures());
            }
            boolean saved = false;
            if (coreResult.updatedSecurities() > 0) {
                try {
                    persistence.saveAtomically(managed);
                    saved = true;
                } catch (IOException | RuntimeException e) {
                    rollbackFromDiskOrPoison(managed, e);
                    throw e;
                }
            }
            long duration = System.currentTimeMillis() - start;
            return new QuoteRefreshResult(
                fileId,
                managed.revision(),
                coreResult.updatedSecurities(),
                coreResult.failedSecurities(),
                coreResult.skippedSecurities(),
                saved,
                duration,
                coreResult.errors(),
                coreResult.missingCredentials()
            );
        });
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
