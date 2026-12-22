package dev.folio;

import dev.folio.api.FolioServer;
import dev.folio.core.PortfolioClientAdapter;
import dev.folio.core.PortfolioWriteAdapter;
import dev.folio.core.RedactingPrintStream;
import dev.folio.core.live.LiveQuoteSource;
import dev.folio.service.AccountingRulesService;
import dev.folio.service.AuditLogService;
import dev.folio.service.CalculationService;
import dev.folio.service.FolioConfig;
import dev.folio.service.ImportService;
import dev.folio.service.LivePortfolios;
import dev.folio.service.LiveQuoteService;
import dev.folio.service.LiveService;
import dev.folio.service.LiveSettingsService;
import dev.folio.service.YahooOfferService;
import dev.folio.core.ErrorReporter;
import dev.folio.service.ErrorLogService;
import dev.folio.service.NoticeService;
import dev.folio.service.RotatingLogFile;
import dev.folio.service.QuoteSourceService;
import dev.folio.service.PersistenceService;
import dev.folio.service.PlanAutoBookingService;
import dev.folio.service.PortfolioRegistry;
import dev.folio.service.ExchangeRateService;
import dev.folio.service.QuoteUpdateService;
import dev.folio.service.SecuritySearchService;
import dev.folio.service.WriteService;
import java.time.Clock;
import name.abuchen.portfolio.online.Factory;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

public final class FolioApplication {

    private static final Logger log = LoggerFactory.getLogger(FolioApplication.class);

    public static void main(String[] args) throws Exception {
        long startMs = System.currentTimeMillis();
        FolioConfig config = FolioConfig.fromEnv();
        if (FolioConfig.logFileEnabled()) {
            RotatingLogFile.install(config.dataDir());
        }
        RedactingPrintStream.install();
        ErrorLogService errorLog = new ErrorLogService(config.dataDir());
        ErrorReporter.setSink(errorLog::record);
        Thread.setDefaultUncaughtExceptionHandler((thread, e) -> {
            log.error("Uncaught exception in thread {}", thread.getName(), e);
            errorLog.record("Thread " + thread.getName(), e);
        });

        PortfolioClientAdapter adapter = new PortfolioClientAdapter();
        PortfolioWriteAdapter writeAdapter = new PortfolioWriteAdapter();
        PersistenceService persistence = new PersistenceService(
            adapter, config.backupEnabled(), config.backupRetentionDays(), config.snapshotRetention());
        PortfolioRegistry registry = new PortfolioRegistry(
            config.dataDir(), adapter, config.filePasswords());
        registry.start();

        QuoteSourceService quoteSources = new QuoteSourceService(config.dataDir(), FolioConfig.ppPrefsFile(), registry);
        LiveQuoteService liveQuotes = new LiveQuoteService(Clock.systemDefaultZone());
        LiveSettingsService liveSettings = new LiveSettingsService(config.dataDir());
        LiveQuoteSource liveSource = new LiveQuoteSource(Factory::getQuoteFeedProvider, quoteSources::feedReady,
            quoteSources::ppPlan, Clock.systemDefaultZone());
        LivePortfolios livePortfolios = new LivePortfolios(registry, adapter, liveQuotes, liveSource, liveSettings::enabled, Clock.systemDefaultZone());
        CalculationService calculations = new CalculationService(registry, adapter, livePortfolios);
        QuoteUpdateService quoteUpdates = new QuoteUpdateService(
            registry, adapter, persistence, config.quoteRefreshEnabled(), config.quoteRefreshHourUtc(), config.readOnly());
        quoteUpdates.startScheduler();
        ExchangeRateService exchangeRates = new ExchangeRateService(
            config.dataDir(), calculations, FolioConfig.fxRefreshEnabled(), config.quoteRefreshHourUtc());
        exchangeRates.start();
        quoteUpdates.setExchangeRates(exchangeRates);
        quoteSources.start(true);
        quoteUpdates.setQuoteSources(quoteSources);
        NoticeService notices = new NoticeService(quoteSources, errorLog, registry);

        AuditLogService auditLog = new AuditLogService(config.dataDir());
        AccountingRulesService accountingRules = new AccountingRulesService(config.dataDir());
        WriteService writeService = new WriteService(
            config, registry, adapter, writeAdapter, persistence, calculations, auditLog, accountingRules);
        writeService.setQuoteSources(quoteSources);
        SecuritySearchService search = new SecuritySearchService(registry, quoteSources);
        writeService.setSearch(search);
        notices.setSearch(search);
        ImportService importService = new ImportService(writeService.executor());
        // Like PP desktop on open: plans flagged "create transactions automatically" book their due executions.
        PlanAutoBookingService planAutoBooking = new PlanAutoBookingService(registry, writeService.executor(), config.readOnly());
        planAutoBooking.start();

        FolioServer server = new FolioServer(
            config, registry, calculations, quoteUpdates, writeService, importService, accountingRules,
            quoteSources, notices, new LiveService(livePortfolios, calculations, liveSettings,
                new YahooOfferService(registry, livePortfolios, liveSource, writeService.executor())));
        int boundPort = server.start(config.port());

        Runtime.getRuntime().addShutdownHook(new Thread(() -> {
            log.info("Shutting down Folio...");
            quoteUpdates.close();
            liveQuotes.close();
            planAutoBooking.close();
            exchangeRates.close();
            search.close();
            quoteSources.close();
            server.close();
            registry.close();
        }, "folio-shutdown"));

        log.info("Folio v{} started on http://0.0.0.0:{} in {} ms (dataDir={}, files={}, authMode={}, readOnly={})",
            FolioConfig.VERSION, boundPort, System.currentTimeMillis() - startMs,
            config.dataDir(), registry.count(), config.authMode(), config.readOnly());
    }
}
