package dev.folio.service;

import com.github.benmanes.caffeine.cache.AsyncCache;
import com.github.benmanes.caffeine.cache.Caffeine;
import dev.folio.core.CoreErrors.CoreValidationException;
import dev.folio.core.ErrorCode;
import dev.folio.core.PortfolioClientAdapter;
import dev.folio.core.model.CoreModels.*;
import dev.folio.core.report.PeriodReports;
import dev.folio.service.ServiceExceptions.InvalidQueryException;
import dev.folio.service.ServiceExceptions.PortfolioNotFoundException;
import java.time.Duration;
import java.time.LocalDate;
import java.util.Objects;
import java.util.Set;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionException;
import java.util.concurrent.atomic.AtomicLong;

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
        String extra
    ) {}

    private final PortfolioRegistry registry;
    private final PortfolioClientAdapter adapter;
    private final AsyncCache<CacheKey, Object> cache;
    /** Bumped by {@link #invalidateAll()}, so a calculation still running across it is never served. */
    private final AtomicLong generation = new AtomicLong();

    public CalculationService(PortfolioRegistry registry, PortfolioClientAdapter adapter) {
        this.registry = registry;
        this.adapter = adapter;
        this.cache = Caffeine.newBuilder()
            .maximumSize(500)
            .expireAfterWrite(Duration.ofMinutes(10))
            .buildAsync();
    }

    public AccountsSummary getAccounts(String fileId, LocalDate asOf, String currency) {
        return computeCached(fileId, "accounts", null, null, asOf, currency, null,
            managed -> adapter.computeAccounts(fileId, managed.client(), asOf, currency));
    }

    public LedgerReport getLedger(String fileId, String ownerUuid, LocalDate asOf, String currency,
                                  int limit, int offset) {
        return computeCached(fileId, "ledger", ownerUuid, null, asOf, currency, limit + "|" + offset,
            managed -> adapter.computeLedger(fileId, managed.client(), ownerUuid, asOf, currency, limit, offset)
                .orElseThrow(() -> new PortfolioNotFoundException(ErrorCode.ACCOUNT_NOT_FOUND, java.util.Map.of("uuid", ownerUuid),
                    "No account or depot with uuid '" + ownerUuid + "' in file '" + fileId + "'.")));
    }

    public OverviewReport getOverview(String fileId, String filter, LocalDate from, LocalDate to, String currency) {
        return getPeriodReports(fileId, filter, from, to, currency).overview();
    }

    public PerformanceReport getPerformance(String fileId, String filter, LocalDate from, LocalDate to, String currency) {
        return getPeriodReports(fileId, filter, from, to, currency).performance();
    }

    public MonthlyReturnsReport getMonthlyReturns(String fileId, String filter, LocalDate from, LocalDate to, String currency) {
        return computeCached(fileId, "monthly-returns", filter, from, to, currency, null,
            managed -> adapter.computeMonthlyReturns(fileId, managed.client(), filter, from, to, currency));
    }

    public PerformanceCalculation getPerformanceCalculation(String fileId, String filter, LocalDate from, LocalDate to,
                                                            String currency) {
        return computeCached(fileId, "performance-calculation", filter, from, to, currency, null,
            managed -> adapter.computePerformanceCalculation(fileId, managed.client(), filter, from, to, currency));
    }

    public ContributorsReport getContributors(String fileId, String filter, LocalDate from, LocalDate to, String currency) {
        return computeCached(fileId, "contributors", filter, from, to, currency, null,
            managed -> adapter.computeContributors(fileId, managed.client(), filter, from, to, currency));
    }

    private PeriodReports getPeriodReports(String fileId, String filter, LocalDate from, LocalDate to, String currency) {
        return computeCached(fileId, "period", filter, from, to, currency, null,
            managed -> adapter.computePeriodReports(fileId, managed.client(), filter, from, to, currency));
    }

    public HoldingsReport getHoldings(String fileId, String filter, LocalDate asOf, String currency, boolean includeZero) {
        return computeCached(fileId, "holdings", filter, null, asOf, currency, String.valueOf(includeZero),
            managed -> adapter.computeHoldings(fileId, managed.client(), filter, asOf, currency, includeZero));
    }

    public InstrumentDetail getInstrumentDetail(String fileId, String securityUuid, String filter,
                                                LocalDate from, LocalDate to, String currency) {
        return computeCached(fileId, "instrument", filter, from, to, currency, securityUuid,
            managed -> adapter.computeInstrumentDetail(fileId, managed.client(), securityUuid, filter, from, to, currency)
                .orElseThrow(() -> new PortfolioNotFoundException(ErrorCode.INSTRUMENT_NOT_FOUND,
                    java.util.Map.of("uuid", securityUuid), "No instrument with uuid '" + securityUuid + "' in file '" + fileId + "'.")));
    }

    public InstrumentsListReport getInstruments(String fileId, boolean includeRetired) {
        return computeCached(fileId, "instruments-list", null, null, null, null, String.valueOf(includeRetired),
            managed -> adapter.computeInstruments(fileId, managed.client(), includeRetired));
    }

    public dev.folio.core.ops.WatchlistOps.WatchlistsReport getWatchlists(String fileId) {
        return computeCached(fileId, "watchlists", null, null, null, null, null,
            managed -> dev.folio.core.ops.WatchlistOps.report(fileId, managed.client()));
    }

    public dev.folio.core.ops.ReportingPeriodOps.ReportingPeriodsReport getReportingPeriods(String fileId) {
        return computeCached(fileId, "reporting-periods", null, null, null, null, null,
            managed -> dev.folio.core.ops.ReportingPeriodOps.report(fileId, managed.client()));
    }

    public dev.folio.core.ops.PlanOps.PlansReport getPlans(String fileId) {
        return computeCached(fileId, "plans", null, null, null, null, null,
            managed -> dev.folio.core.ops.PlanOps.report(fileId, managed.client()));
    }

    public dev.folio.core.ops.AttributeOps.AttributesReport getAttributes(String fileId) {
        return computeCached(fileId, "attributes", null, null, null, null, null,
            managed -> dev.folio.core.ops.AttributeOps.report(fileId, managed.client()));
    }

    public DividendsReport getDividends(String fileId, String filter, LocalDate from, LocalDate to, String currency) {
        return computeCached(fileId, "dividends", filter, from, to, currency, null,
            managed -> adapter.computeDividends(fileId, managed.client(), filter, from, to, currency));
    }

    public TaxonomiesReport getTaxonomies(String fileId, String filter, LocalDate asOf, String currency) {
        return computeCached(fileId, "taxonomies", filter, null, asOf, currency, null,
            managed -> adapter.computeTaxonomies(fileId, managed.client(), filter, asOf, currency));
    }

    public TaxonomyHistoryReport getTaxonomyHistory(String fileId, String taxonomyId, String filter,
                                                    LocalDate from, LocalDate to, String currency) {
        return computeCached(fileId, "taxonomy-history", filter, from, to, currency, taxonomyId,
            managed -> adapter.computeTaxonomyHistory(fileId, managed.client(), taxonomyId, filter, from, to, currency)
                .orElseThrow(() -> new PortfolioNotFoundException(ErrorCode.TAXONOMY_NOT_FOUND,
                    java.util.Map.of("id", taxonomyId), "No taxonomy with id '" + taxonomyId + "' in file '" + fileId + "'.")));
    }

    public TransactionsPage getTransactions(String fileId, String filter, LocalDate from, LocalDate to,
                                            String currency, Set<String> types, String securityUuid,
                                            String search, String sortBy, String sortDir,
                                            int limit, int offset) {
        String extra = Objects.toString(types, "") + "|" + Objects.toString(securityUuid, "")
            + "|" + Objects.toString(search, "") + "|" + Objects.toString(sortBy, "date")
            + "|" + Objects.toString(sortDir, "desc") + "|" + limit + "|" + offset;
        return computeCached(fileId, "transactions", filter, from, to, currency, extra,
            managed -> adapter.computeTransactions(
                fileId, managed.client(), filter, from, to, currency, types, securityUuid, search,
                sortBy, sortDir, limit, offset));
    }

    public TradesReport getTrades(String fileId, String filter, String currency, String status,
                                  String securityUuid, String sortBy, String sortDir) {
        String extra = Objects.toString(status, "all") + "|" + Objects.toString(securityUuid, "")
            + "|" + Objects.toString(sortBy, "entryDate") + "|" + Objects.toString(sortDir, "desc");
        return computeCached(fileId, "trades", filter, null, null, currency, extra,
            managed -> adapter.computeTrades(
                fileId, managed.client(), filter, currency, status, securityUuid, sortBy, sortDir));
    }

    /**
     * One computation per key: the first request computes, identical ones arriving meanwhile wait for its result.
     * They wait before taking any portfolio lock, so this cannot deadlock: the computing request may queue behind a
     * writer, but nobody waiting here holds a lock that writer needs. A failure reaches the requests already waiting
     * (same question, same answer) and is forgotten before they wake up, so the next request computes again.
     */
    @SuppressWarnings("unchecked")
    private <T> T computeCached(String fileId, String op, String filter, LocalDate from, LocalDate to,
                                String currency, String extra, java.util.function.Function<ManagedPortfolio, T> compute) {
        ManagedPortfolio managed = registry.require(fileId);
        CacheKey key = new CacheKey(fileId, managed.revision(), generation.get(), LocalDate.now(), op, filter, from, to, currency, extra);
        CompletableFuture<Object> own = new CompletableFuture<>();
        CompletableFuture<Object> existing = cache.asMap().putIfAbsent(key, own);
        if (existing != null) {
            return (T) await(existing);
        }
        try {
            T computed = registry.readLocked(fileId, m -> {
                try {
                    return compute.apply(m);
                } catch (CoreValidationException e) {
                    throw new InvalidQueryException(e.code(), e.params(), e.getMessage());
                } catch (IllegalArgumentException e) {
                    throw new InvalidQueryException(e.getMessage());
                }
            });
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
