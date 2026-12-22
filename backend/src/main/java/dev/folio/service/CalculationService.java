package dev.folio.service;

import com.github.benmanes.caffeine.cache.AsyncCache;
import com.github.benmanes.caffeine.cache.Caffeine;
import dev.folio.core.SecurityPrices;
import dev.folio.core.SecurityPrices.SecurityPricesReport;
import dev.folio.core.ClientFilters;
import dev.folio.core.CoreErrors.CoreNotFoundException;
import dev.folio.core.CoreErrors.CoreValidationException;
import dev.folio.core.ErrorCode;
import dev.folio.core.PortfolioClientAdapter;
import dev.folio.core.model.CoreModels.*;
import dev.folio.core.model.LiveModels.LiveDay;
import dev.folio.core.model.LiveModels.LiveQuote;
import dev.folio.core.model.LiveModels.LiveSecurityDay;
import dev.folio.core.model.Nullable;
import dev.folio.core.report.CsvExport;
import dev.folio.core.report.LiveReports;
import dev.folio.core.report.PeriodReports;
import dev.folio.core.report.TradeQuery;
import dev.folio.service.ServiceExceptions.InvalidQueryException;
import dev.folio.service.ServiceExceptions.PortfolioNotFoundException;
import java.math.BigDecimal;
import java.time.Duration;
import java.time.LocalDate;
import java.util.List;
import java.util.Objects;
import java.util.Set;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionException;
import java.util.concurrent.atomic.AtomicLong;
import java.util.function.Function;
import java.util.function.Supplier;
import name.abuchen.portfolio.model.Client;

/**
 * Application service providing cached, read-locked portfolio calculations.
 * Every cache key includes (fileId, revision) so writes/reloads automatically bypass stale entries, and
 * identical requests running at the same time share one computation.
 */
public class CalculationService {

    private record CacheKey(
        String fileId,
        long revision,
        long generation,
        /** Reports without an end date run up to today. */
        LocalDate today,
        String operation,
        String filter,
        LocalDate from,
        LocalDate to,
        String currency,
        String extra,
        /** Of the live quotes the report was computed with; 0 for the closing prices of the file. */
        long liveVersion
    ) {}

    /** What a report values securities with. */
    public enum Prices {
        /** The prices of the file. */
        STORED,
        /** Those plus the live quotes {@link LiveService} has loaded; without any the same as {@link #STORED}. */
        LIVE
    }

    private final PortfolioRegistry registry;
    private final PortfolioClientAdapter adapter;
    private final @Nullable LivePortfolios live;
    private final AsyncCache<CacheKey, Object> cache;
    /** Bumped by {@link #invalidateAll()}, so a calculation still running across it is never served. */
    private final AtomicLong generation;
    private final Prices prices;

    public CalculationService(PortfolioRegistry registry, PortfolioClientAdapter adapter) {
        this(registry, adapter, null);
    }

    /** @param live null where reports only know the prices of the file */
    public CalculationService(PortfolioRegistry registry, PortfolioClientAdapter adapter, @Nullable LivePortfolios live) {
        this.registry = registry;
        this.adapter = adapter;
        this.live = live;
        this.cache = Caffeine.newBuilder()
            .maximumSize(500)
            .expireAfterWrite(Duration.ofMinutes(10))
            .buildAsync();
        this.generation = new AtomicLong();
        this.prices = Prices.STORED;
    }

    private CalculationService(CalculationService shared, Prices prices) {
        this.registry = shared.registry;
        this.adapter = shared.adapter;
        this.live = shared.live;
        this.cache = shared.cache;
        this.generation = shared.generation;
        this.prices = prices;
    }

    /** The same reports, valued with {@code wanted}. */
    public CalculationService with(Prices wanted) {
        return wanted == prices ? this : new CalculationService(this, wanted);
    }

    /** Value and change of the last trading day with the live quotes loaded so far. */
    LiveReports.Day getLiveDay(String fileId, String filter, String currency) {
        return computeCached(fileId, "live-day", filter, null, null, currency, null,
            client -> LiveReports.day(fileId, client, filter, currency));
    }

    /** The moments of that day; empty without live quotes. */
    LiveDay getLiveCurve(String fileId, String filter, String currency) {
        LiveReports.Day day = getLiveDay(fileId, filter, currency);
        LivePortfolios.View view = live == null ? null : live.current(fileId);
        if (view == null) {
            return new LiveDay(fileId, day.filter(), day.currency(), 0, day.day(), null, List.of(), List.of());
        }
        return computeCached(fileId, "live-curve", filter, null, null, currency, null, view.version(),
            () -> LiveReports.curve(fileId, view.version(), view.client(), view.quotes(), filter, currency));
    }

    /** {@code quote} is what {@code /live} shows for it, null without a live quote. */
    LiveSecurityDay getLiveSecurity(String fileId, String uuid, @Nullable LiveQuote quote) {
        LivePortfolios.View view = quote == null || live == null ? null : live.current(fileId);
        Function<Client, LiveSecurityDay> report = client -> LiveReports.security(fileId, client, uuid,
            view == null ? 0 : view.version(), quote, view == null ? null : view.quotes().get(uuid))
            .orElseThrow(() -> new PortfolioNotFoundException(ErrorCode.INSTRUMENT_NOT_FOUND,
                java.util.Map.of("uuid", uuid), "No instrument with uuid '" + uuid + "' in file '" + fileId + "'."));
        return view == null ? registry.readLocked(fileId, m -> report.apply(m.client())) : view.client().read(report);
    }

    public AccountsSummary getAccounts(String fileId, LocalDate asOf, String currency) {
        return computeCached(fileId, "accounts", null, null, asOf, currency, null,
            client -> adapter.computeAccounts(fileId, client, asOf, currency));
    }

    public LedgerReport getLedger(String fileId, String ownerUuid, LocalDate asOf, String currency,
                                  int limit, int offset) {
        return computeCached(fileId, "ledger", ownerUuid, null, asOf, currency, limit + "|" + offset,
            client -> adapter.computeLedger(fileId, client, ownerUuid, asOf, currency, limit, offset)
                .orElseThrow(() -> new PortfolioNotFoundException(ErrorCode.ACCOUNT_NOT_FOUND, java.util.Map.of("uuid", ownerUuid),
                    "No account or depot with uuid '" + ownerUuid + "' in file '" + fileId + "'.")));
    }

    public OverviewReport getOverview(String fileId, String filter, LocalDate from, LocalDate to, String currency) {
        return getPeriodReports(fileId, filter, from, to, currency, List.of()).overview();
    }

    public PerformanceReport getPerformance(String fileId, String filter, LocalDate from, LocalDate to, String currency,
                                            List<String> benchmarks) {
        return getPeriodReports(fileId, filter, from, to, currency, benchmarks).performance();
    }

    public MonthlyReturnsReport getMonthlyReturns(String fileId, String filter, LocalDate from, LocalDate to, String currency) {
        return computeCached(fileId, "monthly-returns", filter, from, to, currency, null,
            client -> adapter.computeMonthlyReturns(fileId, client, filter, from, to, currency));
    }

    public PerformanceCalculation getPerformanceCalculation(String fileId, String filter, LocalDate from, LocalDate to,
                                                            String currency) {
        return computeCached(fileId, "performance-calculation", filter, from, to, currency, null,
            client -> adapter.computePerformanceCalculation(fileId, client, filter, from, to, currency));
    }

    public ContributorsReport getContributors(String fileId, String filter, LocalDate from, LocalDate to, String currency) {
        return computeCached(fileId, "contributors", filter, from, to, currency, null,
            client -> adapter.computeContributors(fileId, client, filter, from, to, currency));
    }

    public RiskReport getRisk(String fileId, String filter, LocalDate from, LocalDate to, String currency) {
        return computeCached(fileId, "risk", filter, from, to, currency, null,
            client -> adapter.computeRisk(fileId, client, filter, from, to, currency));
    }

    public WealthReport getWealth(String fileId, String filter, LocalDate from, LocalDate to, String currency) {
        return computeCached(fileId, "wealth", filter, from, to, currency, null,
            client -> adapter.computeWealth(fileId, client, filter, from, to, currency));
    }

    public SecurityPerformanceReport getSecurityPerformance(String fileId, String filter, LocalDate from, LocalDate to,
                                                            String currency, String costMethod) {
        String extra = costMethod != null ? costMethod : "fifo";
        return computeCached(fileId, "security-performance", filter, from, to, currency, extra,
            client -> adapter.computeSecurityPerformance(fileId, client, filter, from, to, currency, costMethod));
    }

    private PeriodReports getPeriodReports(String fileId, String filter, LocalDate from, LocalDate to, String currency,
                                           List<String> benchmarks) {
        return computeCached(fileId, "period", filter, from, to, currency,
            benchmarks.isEmpty() ? null : String.join(",", benchmarks),
            client -> adapter.computePeriodReports(fileId, client, filter, from, to, currency, benchmarks));
    }

    /** @param groupBy id of the classification to group by; null for none */
    public HoldingsReport getHoldings(String fileId, String filter, LocalDate asOf, String currency,
                                      boolean includeZero, String groupBy) {
        return computeCached(fileId, "holdings", filter, null, asOf, currency, includeZero + ":" + groupBy,
            client -> adapter.computeHoldings(fileId, client, filter, asOf, currency, includeZero, groupBy)
                .orElseThrow(() -> new PortfolioNotFoundException(ErrorCode.TAXONOMY_NOT_FOUND,
                    java.util.Map.of("id", groupBy), "No taxonomy with id '" + groupBy + "' in file '" + fileId + "'.")));
    }

    public InstrumentDetail getInstrumentDetail(String fileId, String securityUuid, String filter,
                                                LocalDate from, LocalDate to, String currency) {
        return computeCached(fileId, "instrument", filter, from, to, currency, securityUuid,
            client -> adapter.computeInstrumentDetail(fileId, client, securityUuid, filter, from, to, currency)
                .orElseThrow(() -> new PortfolioNotFoundException(ErrorCode.INSTRUMENT_NOT_FOUND,
                    java.util.Map.of("uuid", securityUuid), "No instrument with uuid '" + securityUuid + "' in file '" + fileId + "'.")));
    }

    public InstrumentsListReport getInstruments(String fileId, boolean includeRetired) {
        return computeCached(fileId, "instruments-list", null, null, null, null, String.valueOf(includeRetired),
            client -> adapter.computeInstruments(fileId, client, includeRetired));
    }

    public SecurityPricesReport getSecurityPrices(String fileId, LocalDate asOf) {
        return computeCached(fileId, "security-prices", null, null, asOf, null, null,
            client -> SecurityPrices.report(fileId, client, asOf));
    }

    public dev.folio.core.ops.WatchlistOps.WatchlistsReport getWatchlists(String fileId) {
        return computeCached(fileId, "watchlists", null, null, null, null, null,
            client -> dev.folio.core.ops.WatchlistOps.report(fileId, client));
    }

    public dev.folio.core.ops.ReportingPeriodOps.ReportingPeriodsReport getReportingPeriods(String fileId) {
        return computeCached(fileId, "reporting-periods", null, null, null, null, null,
            client -> dev.folio.core.ops.ReportingPeriodOps.report(fileId, client));
    }

    public ClientFilters.ClientFiltersReport getClientFilters(String fileId) {
        return computeCached(fileId, "client-filters", null, null, null, null, null,
            client -> ClientFilters.report(fileId, client));
    }

    public dev.folio.core.ops.PlanOps.PlansReport getPlans(String fileId) {
        return computeCached(fileId, "plans", null, null, null, null, null,
            client -> dev.folio.core.ops.PlanOps.report(fileId, client));
    }

    public PlansOverview getPlansOverview(String fileId, String filter, String currency) {
        return computeCached(fileId, "plans-overview", filter, null, null, currency, null,
            client -> adapter.computePlansOverview(fileId, client, filter, currency));
    }

    public dev.folio.core.ops.AttributeOps.AttributesReport getAttributes(String fileId) {
        // The day is part of the key: limits compare with the latest price up to today.
        LocalDate today = LocalDate.now();
        return computeCached(fileId, "attributes", null, null, today, null, null,
            client -> dev.folio.core.ops.AttributeOps.report(fileId, client, today));
    }

    public DividendsReport getDividends(String fileId, String filter, LocalDate from, LocalDate to, String currency) {
        return computeCached(fileId, "dividends", filter, from, to, currency, null,
            client -> adapter.computeDividends(fileId, client, filter, from, to, currency));
    }

    public CostReport getFees(String fileId, String filter, LocalDate from, LocalDate to, String currency) {
        return computeCached(fileId, "fees", filter, from, to, currency, null,
            client -> adapter.computeFees(fileId, client, filter, from, to, currency));
    }

    public CostReport getTaxes(String fileId, String filter, LocalDate from, LocalDate to, String currency) {
        return computeCached(fileId, "taxes", filter, from, to, currency, null,
            client -> adapter.computeTaxes(fileId, client, filter, from, to, currency));
    }

    public TaxonomiesReport getTaxonomies(String fileId, String filter, LocalDate asOf, String currency) {
        return computeCached(fileId, "taxonomies", filter, null, asOf, currency, null,
            client -> adapter.computeTaxonomies(fileId, client, filter, asOf, currency));
    }

    public RebalancingReport getRebalancing(String fileId, String taxonomyId, String filter, LocalDate asOf, String currency,
                                            BigDecimal amountToInvest, boolean includeNotHeld) {
        return computeCached(fileId, "rebalancing", filter, null, asOf, currency,
            taxonomyId + "|" + amountToInvest.toPlainString() + "|" + includeNotHeld,
            client -> adapter.computeRebalancing(fileId, client, taxonomyId, filter, asOf, currency, amountToInvest, includeNotHeld)
                .orElseThrow(() -> taxonomyNotFound(fileId, taxonomyId)));
    }

    private static PortfolioNotFoundException taxonomyNotFound(String fileId, String taxonomyId) {
        return new PortfolioNotFoundException(ErrorCode.TAXONOMY_NOT_FOUND, java.util.Map.of("id", taxonomyId),
            "No taxonomy with id '" + taxonomyId + "' in file '" + fileId + "'.");
    }

    public TaxonomyHistoryReport getTaxonomyHistory(String fileId, String taxonomyId, String filter,
                                                    LocalDate from, LocalDate to, String currency) {
        return computeCached(fileId, "taxonomy-history", filter, from, to, currency, taxonomyId,
            client -> adapter.computeTaxonomyHistory(fileId, client, taxonomyId, filter, from, to, currency)
                .orElseThrow(() -> taxonomyNotFound(fileId, taxonomyId)));
    }

    public TransactionsPage getTransactions(String fileId, String filter, LocalDate from, LocalDate to,
                                            String currency, Set<String> types, String securityUuid,
                                            String plan, String search, String sortBy, String sortDir,
                                            int limit, int offset) {
        String extra = Objects.toString(types, "") + "|" + Objects.toString(securityUuid, "")
            + "|" + Objects.toString(plan, "") + "|" + Objects.toString(search, "") + "|" + Objects.toString(sortBy, "date")
            + "|" + Objects.toString(sortDir, "desc") + "|" + limit + "|" + offset;
        return computeCached(fileId, "transactions", filter, from, to, currency, extra,
            client -> adapter.computeTransactions(
                fileId, client, filter, from, to, currency, types, securityUuid, plan, search,
                sortBy, sortDir, limit, offset));
    }

    public TradesReport getTrades(String fileId, String filter, String currency, TradeQuery query) {
        return computeCached(fileId, "trades", filter, null, null, currency, query.toString(),
            client -> {
                try {
                    return adapter.computeTrades(fileId, client, filter, currency, query);
                } catch (CoreNotFoundException e) {
                    throw new PortfolioNotFoundException(e.code(), e.params(), e.getMessage());
                }
            });
    }

    public CsvExport.Result exportTransactionsCsv(String fileId, String filter, LocalDate from, LocalDate to,
                                                  Set<String> types, String securityUuid, String search) {
        return computeUncached(fileId, client -> adapter.exportTransactionsCsv(
            fileId, client, filter, from, to, types, securityUuid, search));
    }

    public CsvExport.Result exportAccountCsv(String fileId, String ownerUuid, LocalDate from, LocalDate to) {
        return computeUncached(fileId, client -> adapter.exportAccountCsv(client, ownerUuid, from, to)
            .orElseThrow(() -> new PortfolioNotFoundException(ErrorCode.ACCOUNT_NOT_FOUND,
                java.util.Map.of("uuid", ownerUuid),
                "No account or depot with uuid '" + ownerUuid + "' in file '" + fileId + "'.")));
    }

    public CsvExport.Result exportSecuritiesCsv(String fileId, boolean includeRetired) {
        return computeUncached(fileId, client -> adapter.exportSecuritiesCsv(fileId, client, includeRetired));
    }

    public CsvExport.Result exportPricesCsv(String fileId, String securityUuid) {
        return computeUncached(fileId, client -> adapter.exportPricesCsv(client, securityUuid)
            .orElseThrow(() -> new PortfolioNotFoundException(ErrorCode.INSTRUMENT_NOT_FOUND,
                java.util.Map.of("uuid", securityUuid),
                "No instrument with uuid '" + securityUuid + "' in file '" + fileId + "'.")));
    }

    /** One classification in PP's JSON format, or a list of all for a null id. */
    public CsvExport.Result exportTaxonomies(String fileId, String taxonomyId) {
        return computeUncached(fileId, client -> adapter.exportTaxonomies(client, taxonomyId)
            .orElseThrow(() -> new PortfolioNotFoundException(ErrorCode.TAXONOMY_NOT_FOUND,
                java.util.Map.of("id", taxonomyId),
                "No taxonomy with id '" + taxonomyId + "' in file '" + fileId + "'.")));
    }

    private <T> T computeUncached(String fileId, Function<Client, T> compute) {
        return registry.readLocked(fileId, m -> {
            try {
                return compute.apply(m.client());
            } catch (CoreValidationException e) {
                throw new InvalidQueryException(e.code(), e.params(), e.getMessage());
            } catch (IllegalArgumentException e) {
                throw new InvalidQueryException(e.getMessage());
            }
        });
    }

    /**
     * One computation per key: the first request computes, identical ones arriving meanwhile wait for its result.
     * They wait before taking any portfolio lock, so this cannot deadlock: the computing request may queue behind a
     * writer, but nobody waiting here holds a lock that writer needs. A failure reaches the requests already waiting
     * (same question, same answer) and is forgotten before they wake up, so the next request computes again.
     */
    private <T> T computeCached(String fileId, String op, String filter, LocalDate from, LocalDate to,
                                String currency, String extra, Function<Client, T> compute) {
        LivePortfolios.View view = prices == Prices.LIVE && live != null ? live.current(fileId) : null;
        return computeCached(fileId, op, filter, from, to, currency, extra, view == null ? 0 : view.version(), () ->
            view != null ? view.client().read(compute) : registry.readLocked(fileId, m -> compute.apply(m.client())));
    }

    @SuppressWarnings("unchecked")
    private <T> T computeCached(String fileId, String op, String filter, LocalDate from, LocalDate to,
                                String currency, String extra, long liveVersion, Supplier<T> compute) {
        ManagedPortfolio managed = registry.require(fileId);
        CacheKey key = new CacheKey(fileId, managed.revision(), generation.get(), LocalDate.now(), op, filter, from, to, currency, extra,
            liveVersion);
        CompletableFuture<Object> own = new CompletableFuture<>();
        CompletableFuture<Object> existing = cache.asMap().putIfAbsent(key, own);
        if (existing != null) {
            return (T) await(existing);
        }
        try {
            T computed;
            try {
                computed = compute.get();
            } catch (CoreValidationException e) {
                throw new InvalidQueryException(e.code(), e.params(), e.getMessage());
            } catch (IllegalArgumentException e) {
                throw new InvalidQueryException(e.getMessage());
            }
            own.complete(computed);
            return computed;
        } catch (Throwable e) {
            cache.asMap().remove(key, own);
            own.completeExceptionally(e);
            throw e;
        }
    }

    private static Object await(CompletableFuture<Object> computation) {
        try {
            return computation.join();
        } catch (CompletionException e) {
            // the original exception decides the HTTP status and error code
            if (e.getCause() instanceof RuntimeException cause) throw cause;
            if (e.getCause() instanceof Error cause) throw cause;
            throw e;
        }
    }

    public void invalidateAll() {
        generation.incrementAndGet();
        cache.synchronous().invalidateAll();
    }
}
