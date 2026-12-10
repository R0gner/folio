package dev.folio.service;

import dev.folio.core.PortfolioClientAdapter;
import dev.folio.core.model.CoreModels.QuoteRefreshCoreResult;
import java.io.IOException;
import java.time.Duration;
import java.time.ZoneOffset;
import java.time.ZonedDateTime;
import java.util.List;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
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
        List<String> errors
    ) {}

    private final PortfolioRegistry registry;
    private final PortfolioClientAdapter adapter;
    private final PersistenceService persistence;
    private final boolean schedulerEnabled;
    private final int scheduleHourUtc;
    private ScheduledExecutorService scheduler;

    public QuoteUpdateService(PortfolioRegistry registry, PortfolioClientAdapter adapter,
                              PersistenceService persistence, boolean schedulerEnabled, int scheduleHourUtc) {
        this.registry = registry;
        this.adapter = adapter;
        this.persistence = persistence;
        this.schedulerEnabled = schedulerEnabled;
        this.scheduleHourUtc = Math.max(0, Math.min(23, scheduleHourUtc));
    }

    public void startScheduler() {
        if (!schedulerEnabled) {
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
            }
        }
    }

    public QuoteRefreshResult refreshFile(String fileId) throws IOException {
        long start = System.currentTimeMillis();
        return registry.writeLocked(fileId, managed -> {
            QuoteRefreshCoreResult coreResult = adapter.refreshQuotes(managed.client());
            boolean saved = false;
            if (coreResult.updatedSecurities() > 0) {
                persistence.saveAtomically(managed);
                saved = true;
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
                coreResult.errors()
            );
        });
    }

    @Override
    public void close() {
        if (scheduler != null) {
            scheduler.shutdownNow();
        }
    }
}
