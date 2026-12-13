package dev.folio.service;

import java.lang.reflect.Field;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.time.ZoneOffset;
import java.time.ZonedDateTime;
import java.util.Optional;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.function.Supplier;
import name.abuchen.portfolio.money.ExchangeRateProvider;
import name.abuchen.portfolio.money.ExchangeRateProviderFactory;
import name.abuchen.portfolio.money.impl.ECBExchangeRateProvider;
import org.eclipse.core.runtime.NullProgressMonitor;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * Keeps PP's ECB exchange rates current, like the desktop app does in its workspace.
 *
 * <p>PP core ships only one fixed rate per currency (from 2015) and loads/updates the ECB history
 * through an OSGi state location that does not exist outside Eclipse, so without this every foreign
 * currency value in Folio used a 2015 rate. We point the ECB provider at
 * {@code <dataDir>/exchange-rates/} (persistent), load the cache at start, fetch the ECB feed in
 * the background and then daily, and drop cached calculations after each update.
 *
 * <p>Without a cache (first start) only PP's fixed 2015 rates exist, so start waits for
 * the first download (bounded) before Folio serves anything; otherwise every first read would show
 * totals that silently change a second later.
 */
public class ExchangeRateService implements AutoCloseable {

    private static final Logger log = LoggerFactory.getLogger(ExchangeRateService.class);
    private static final String CACHE_FILE = "ecb_exchange_rates.pb";
    private static final Duration FIRST_DOWNLOAD_WAIT = Duration.ofSeconds(10);

    private final Path storageDir;
    private final CalculationService calculations;
    private final boolean schedulerEnabled;
    private final int scheduleHourUtc;
    private ScheduledExecutorService scheduler;
    private ECBExchangeRateProvider ecb;

    public ExchangeRateService(Path dataDir, CalculationService calculations, boolean schedulerEnabled,
                               int scheduleHourUtc) {
        this.storageDir = dataDir.resolve("exchange-rates");
        this.calculations = calculations;
        this.schedulerEnabled = schedulerEnabled;
        this.scheduleHourUtc = Math.max(0, Math.min(23, scheduleHourUtc));
    }

    /**
     * Loads the persisted rates now (fast, local); the ECB download runs in the background. Without
     * persisted rates it waits up to {@link #FIRST_DOWNLOAD_WAIT} for that download.
     */
    public void start() {
        Optional<ECBExchangeRateProvider> provider = ExchangeRateProviderFactory.getProviders().stream()
            .filter(ECBExchangeRateProvider.class::isInstance)
            .map(ECBExchangeRateProvider.class::cast)
            .findFirst();
        if (provider.isEmpty()) {
            log.warn("PP's ECB exchange rate provider is not registered; foreign currencies use fixed rates.");
            return;
        }
        ecb = provider.get();
        try {
            Files.createDirectories(storageDir);
            redirectStorage(ecb, storageDir);
            ecb.load(new NullProgressMonitor());
        } catch (Exception e) {
            log.warn("Could not load cached ECB exchange rates from {}: {}", storageDir, e.getMessage());
        }
        scheduler = Executors.newSingleThreadScheduledExecutor(r -> {
            Thread t = new Thread(r, "folio-fx-rates");
            t.setDaemon(true);
            return t;
        });
        boolean cached = Files.exists(storageDir.resolve(CACHE_FILE));
        Future<?> firstUpdate = scheduler.submit(this::updateSafe);
        if (!cached) {
            awaitFirstDownload(firstUpdate);
        }
        if (schedulerEnabled) {
            ZonedDateTime now = ZonedDateTime.now(ZoneOffset.UTC);
            ZonedDateTime next = now.withHour(scheduleHourUtc).withMinute(0).withSecond(0).withNano(0);
            if (!next.isAfter(now)) next = next.plusDays(1);
            scheduler.scheduleAtFixedRate(this::updateSafe, Duration.between(now, next).getSeconds(),
                TimeUnit.DAYS.toSeconds(1), TimeUnit.SECONDS);
        }
    }

    /** Fetches the ECB feed, persists it and invalidates cached reports. Also called by quote refreshes. */
    public synchronized void update() throws Exception {
        if (ecb == null) return;
        long start = System.currentTimeMillis();
        ecb.update(new NullProgressMonitor());
        ecb.save(new NullProgressMonitor());
        calculations.invalidateAll();
        log.info("ECB exchange rates updated in {} ms ({})", System.currentTimeMillis() - start, storageDir);
    }

    private static void awaitFirstDownload(Future<?> firstUpdate) {
        try {
            firstUpdate.get(FIRST_DOWNLOAD_WAIT.toMillis(), TimeUnit.MILLISECONDS);
        } catch (TimeoutException e) {
            log.warn("No ECB exchange rates after {} s; starting with fixed rates until the download finishes.",
                FIRST_DOWNLOAD_WAIT.toSeconds());
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        } catch (ExecutionException e) {
            // updateSafe logs its own failures
        }
    }

    private void updateSafe() {
        try {
            update();
        } catch (Exception e) {
            log.warn("ECB exchange rate update failed: {}", e.getMessage());
            if (e instanceof RuntimeException) dev.folio.core.ErrorReporter.report("ECB exchange rate update", e);
        }
    }

    /** The provider's storage supplier is a final field defaulting to the OSGi state location. */
    private static void redirectStorage(ExchangeRateProvider provider, Path dir) throws ReflectiveOperationException {
        Field field = ECBExchangeRateProvider.class.getDeclaredField("storageDirectory");
        field.setAccessible(true);
        Supplier<Path> supplier = () -> dir;
        field.set(provider, supplier);
    }

    @Override
    public void close() {
        if (scheduler != null) scheduler.shutdownNow();
    }
}
