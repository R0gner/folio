package dev.folio.api;

import dev.folio.core.SecurityPrices.SecurityPricesReport;
import dev.folio.core.ClientFilters.ClientFiltersReport;
import dev.folio.core.ErrorCode;
import dev.folio.core.QuoteStatus.QuoteStatusReport;
import dev.folio.core.report.CsvExport;
import dev.folio.service.CalculationService;
import dev.folio.service.FolioConfig;
import dev.folio.service.PortfolioRegistry;
import dev.folio.service.QuoteUpdateService;
import dev.folio.api.openapi.ApiParam;
import dev.folio.api.openapi.ApiRouter;
import dev.folio.core.model.CoreModels.AccountsSummary;
import dev.folio.core.model.CoreModels.ContributorsReport;
import dev.folio.core.model.CoreModels.CostReport;
import dev.folio.core.model.CoreModels.DividendsReport;
import dev.folio.core.model.CoreModels.HoldingsReport;
import dev.folio.core.model.CoreModels.InstrumentDetail;
import dev.folio.core.model.CoreModels.InstrumentsListReport;
import dev.folio.core.model.CoreModels.LedgerReport;
import dev.folio.core.model.CoreModels.MonthlyReturnsReport;
import dev.folio.core.model.CoreModels.OverviewReport;
import dev.folio.core.model.CoreModels.PerformanceCalculation;
import dev.folio.core.model.CoreModels.PerformanceReport;
import dev.folio.core.model.CoreModels.RiskReport;
import dev.folio.core.model.CoreModels.SecurityPerformanceReport;
import dev.folio.core.model.CoreModels.RebalancingReport;
import dev.folio.core.model.CoreModels.TaxonomiesReport;
import dev.folio.core.model.CoreModels.TaxonomyHistoryReport;
import dev.folio.core.model.CoreModels.TradesReport;
import dev.folio.core.model.CoreModels.PlansOverview;
import dev.folio.core.model.CoreModels.TransactionsPage;
import dev.folio.core.model.CoreModels.WealthReport;
import dev.folio.core.ops.AttributeOps.AttributesReport;
import dev.folio.core.ops.PlanOps.PlansReport;
import dev.folio.core.ops.ReportingPeriodOps.ReportingPeriodsReport;
import dev.folio.core.ops.WatchlistOps.WatchlistsReport;
import dev.folio.core.report.TradeQuery;
import dev.folio.service.QuoteUpdateService.QuoteRefreshResult;
import dev.folio.service.ServiceExceptions.InvalidQueryException;
import io.javalin.http.Context;
import io.javalin.http.HandlerType;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.util.List;
import java.util.Set;

import static dev.folio.core.CoreStrings.blankToNull;
import static dev.folio.api.QueryParams.AS_OF;
import static dev.folio.api.QueryParams.CURRENCY;
import static dev.folio.api.QueryParams.FILTER;
import static dev.folio.api.QueryParams.FROM;
import static dev.folio.api.QueryParams.LIST_FROM;
import static dev.folio.api.QueryParams.LIMIT;
import static dev.folio.api.QueryParams.OFFSET;
import static dev.folio.api.QueryParams.PRICES;
import static dev.folio.api.QueryParams.TO;

/**
 * Registers all /api/v1/* REST endpoints. Contains zero financial math or direct Client mutation.
 */
public class PortfolioRoutes {

    public record HealthResponse(
        String status,
        String version,
        String ppCoreVersion,
        String authMode,
        boolean readOnly,
        int filesLoaded
    ) {}

    /** @param locked password protected files nobody has opened since Folio started; they have no reports until then */
    public record FilesResponse(List<PortfolioRegistry.FileSummary> files, List<PortfolioRegistry.LockedFile> locked) {}

    public record UnlockFileRequest(String password) {
        @Override
        public String toString() {
            return "UnlockFileRequest[]"; // never the password
        }
    }

    private final FolioConfig config;
    private final PortfolioRegistry registry;
    private final CalculationService calculations;
    private final QuoteUpdateService quoteUpdates;

    public PortfolioRoutes(FolioConfig config, PortfolioRegistry registry,
                           CalculationService calculations, QuoteUpdateService quoteUpdates) {
        this.config = config;
        this.registry = registry;
        this.calculations = calculations;
        this.quoteUpdates = quoteUpdates;
    }

    public void register(ApiRouter api) {
        api.get("/api/v1/health", HealthResponse.class, ctx -> new HealthResponse(
            "ok",
            FolioConfig.VERSION,
            FolioConfig.PP_CORE_VERSION,
            config.authMode(),
            config.readOnly(),
            registry.count()
        )).publicRoute();

        api.get("/api/v1/files", FilesResponse.class, ctx ->
            new FilesResponse(registry.listFiles(), registry.lockedFiles()));

        // Writes nothing, so it works in read-only mode too. Not an MCP tool: a password has no place in a chat.
        api.post("/api/v1/files/{id}/unlock", PortfolioRegistry.FileSummary.class, ctx ->
            registry.unlock(ctx.pathParam("id"), unlockPassword(ctx))
        ).body(UnlockFileRequest.class);

        api.get("/api/v1/files/{id}/accounts", AccountsSummary.class, ctx ->
            reports(ctx).getAccounts(ctx.pathParam("id"), asOfOrTo(ctx), currency(ctx))
        ).query(AS_OF, TO, CURRENCY, PRICES);

        api.get("/api/v1/files/{id}/accounts/{uuid}/ledger", LedgerReport.class, ctx -> {
            String id = ctx.pathParam("id");
            String uuid = ctx.pathParam("uuid");
            LocalDate asOf = date(ctx, "asOf");
            String currency = currency(ctx);
            int limit = intParam(ctx, "limit", 100, 1, QueryParams.MAX_LIMIT);
            int offset = intParam(ctx, "offset", 0, 0, Integer.MAX_VALUE);
            return calculations.getLedger(id, uuid, asOf, currency, limit, offset);
        }).query(AS_OF, CURRENCY, LIMIT, OFFSET);

        api.get("/api/v1/files/{id}/overview", OverviewReport.class, ctx -> {
            QueryParams.Range range = range(ctx);
            return reports(ctx).getOverview(ctx.pathParam("id"), ctx.queryParam("filter"), range.from(), range.to(),
                currency(ctx));
        }).query(FILTER, FROM, TO, CURRENCY, PRICES);

        api.get("/api/v1/files/{id}/holdings", HoldingsReport.class, ctx -> {
            boolean includeZero = "true".equalsIgnoreCase(ctx.queryParam("includeZero"))
                || "true".equalsIgnoreCase(ctx.queryParam("includeClosed"));
            return reports(ctx).getHoldings(ctx.pathParam("id"), ctx.queryParam("filter"), asOfOrTo(ctx),
                currency(ctx), includeZero, blankToNull(ctx.queryParam("groupBy")));
        }).query(FILTER, AS_OF, TO, CURRENCY, PRICES, QueryParams.GROUP_BY,
            ApiParam.bool("includeZero", "Include closed positions (shares 0)"),
            ApiParam.bool("includeClosed", "Alias of includeZero"));

        api.get("/api/v1/files/{id}/performance", PerformanceReport.class, ctx -> {
            QueryParams.Range range = range(ctx);
            return reports(ctx).getPerformance(ctx.pathParam("id"), ctx.queryParam("filter"), range.from(), range.to(),
                currency(ctx), List.copyOf(QueryParams.uuids(ctx.queryParam("benchmarks"))));
        }).query(FILTER, FROM, TO, CURRENCY, PRICES, QueryParams.BENCHMARKS);

        api.get("/api/v1/files/{id}/performance/calculation", PerformanceCalculation.class, ctx -> {
            QueryParams.Range range = range(ctx);
            return reports(ctx).getPerformanceCalculation(ctx.pathParam("id"), ctx.queryParam("filter"), range.from(),
                range.to(), currency(ctx));
        }).query(FILTER, FROM, TO, CURRENCY, PRICES);

        api.get("/api/v1/files/{id}/performance/monthly", MonthlyReturnsReport.class, ctx -> {
            QueryParams.Range range = range(ctx);
            return reports(ctx).getMonthlyReturns(ctx.pathParam("id"), ctx.queryParam("filter"), range.from(), range.to(),
                currency(ctx));
        }).query(FILTER, FROM, TO, CURRENCY, PRICES);

        api.get("/api/v1/files/{id}/performance/contributors", ContributorsReport.class, ctx -> {
            QueryParams.Range range = range(ctx);
            return reports(ctx).getContributors(ctx.pathParam("id"), ctx.queryParam("filter"), range.from(), range.to(),
                currency(ctx));
        }).query(FILTER, FROM, TO, CURRENCY, PRICES);

        api.get("/api/v1/files/{id}/performance/risk", RiskReport.class, ctx -> {
            QueryParams.Range range = range(ctx);
            return reports(ctx).getRisk(ctx.pathParam("id"), ctx.queryParam("filter"), range.from(), range.to(),
                currency(ctx));
        }).query(FILTER, FROM, TO, CURRENCY, PRICES);

        api.get("/api/v1/files/{id}/performance/wealth", WealthReport.class, ctx -> {
            QueryParams.Range range = range(ctx);
            return reports(ctx).getWealth(ctx.pathParam("id"), ctx.queryParam("filter"), range.from(), range.to(),
                currency(ctx));
        }).query(FILTER, FROM, TO, CURRENCY, PRICES);

        api.get("/api/v1/files/{id}/performance/securities", SecurityPerformanceReport.class, ctx -> {
            QueryParams.Range range = range(ctx);
            String costMethod = QueryParams.lowerEnum("costMethod", ctx.queryParam("costMethod"), "fifo",
                QueryParams.COST_METHOD_VALUES);
            return reports(ctx).getSecurityPerformance(ctx.pathParam("id"), ctx.queryParam("filter"), range.from(),
                range.to(), currency(ctx), costMethod);
        }).query(FILTER, FROM, TO, CURRENCY, PRICES, QueryParams.COST_METHOD);

        api.get("/api/v1/files/{id}/instruments", InstrumentsListReport.class, ctx -> {
            boolean includeRetired = !"false".equalsIgnoreCase(ctx.queryParam("includeRetired"));
            return calculations.getInstruments(ctx.pathParam("id"), includeRetired);
        }).query(ApiParam.bool("includeRetired", "Include retired securities (default true)"));

        api.get("/api/v1/files/{id}/instruments/{uuid}", InstrumentDetail.class, ctx -> {
            QueryParams.Range range = range(ctx);
            return reports(ctx).getInstrumentDetail(ctx.pathParam("id"), ctx.pathParam("uuid"), ctx.queryParam("filter"),
                range.from(), range.to(), currency(ctx));
        }).query(FILTER, FROM, TO, CURRENCY, PRICES);

        api.get("/api/v1/files/{id}/security-prices", SecurityPricesReport.class,
            ctx -> reports(ctx).getSecurityPrices(ctx.pathParam("id"), asOfOrTo(ctx))).query(AS_OF, TO, PRICES);

        api.get("/api/v1/files/{id}/dividends", DividendsReport.class, ctx -> {
            QueryParams.Range range = range(ctx);
            return calculations.getDividends(ctx.pathParam("id"), ctx.queryParam("filter"), range.from(), range.to(),
                currency(ctx));
        }).query(FILTER, FROM, TO, CURRENCY);

        api.get("/api/v1/files/{id}/fees", CostReport.class, ctx -> {
            QueryParams.Range range = range(ctx);
            return calculations.getFees(ctx.pathParam("id"), ctx.queryParam("filter"), range.from(), range.to(),
                currency(ctx));
        }).query(FILTER, FROM, TO, CURRENCY);

        api.get("/api/v1/files/{id}/taxes", CostReport.class, ctx -> {
            QueryParams.Range range = range(ctx);
            return calculations.getTaxes(ctx.pathParam("id"), ctx.queryParam("filter"), range.from(), range.to(),
                currency(ctx));
        }).query(FILTER, FROM, TO, CURRENCY);

        api.get("/api/v1/files/{id}/watchlists", WatchlistsReport.class,
            ctx -> reports(ctx).getWatchlists(ctx.pathParam("id"))).query(PRICES);
        api.get("/api/v1/files/{id}/reporting-periods", ReportingPeriodsReport.class,
            ctx -> calculations.getReportingPeriods(ctx.pathParam("id")));
        api.get("/api/v1/files/{id}/client-filters", ClientFiltersReport.class,
            ctx -> calculations.getClientFilters(ctx.pathParam("id")));
        api.get("/api/v1/files/{id}/plans", PlansReport.class, ctx -> calculations.getPlans(ctx.pathParam("id")));
        api.get("/api/v1/files/{id}/plans/overview", PlansOverview.class, ctx ->
            calculations.getPlansOverview(ctx.pathParam("id"), ctx.queryParam("filter"), currency(ctx))
        ).query(FILTER, CURRENCY);
        api.get("/api/v1/files/{id}/attributes", AttributesReport.class,
            ctx -> calculations.getAttributes(ctx.pathParam("id")));

        api.get("/api/v1/files/{id}/taxonomies", TaxonomiesReport.class, ctx ->
            reports(ctx).getTaxonomies(ctx.pathParam("id"), ctx.queryParam("filter"), asOfOrTo(ctx), currency(ctx))
        ).query(FILTER, AS_OF, TO, CURRENCY, PRICES);

        api.get("/api/v1/files/{id}/taxonomies/{taxonomyId}/rebalancing", RebalancingReport.class, ctx ->
            reports(ctx).getRebalancing(ctx.pathParam("id"), ctx.pathParam("taxonomyId"), ctx.queryParam("filter"),
                asOfOrTo(ctx), currency(ctx), QueryParams.amount("amountToInvest", ctx.queryParam("amountToInvest")),
                !"false".equalsIgnoreCase(ctx.queryParam("includeNotHeld")))
        ).query(FILTER, AS_OF, TO, CURRENCY, PRICES, QueryParams.AMOUNT_TO_INVEST, QueryParams.INCLUDE_NOT_HELD);

        api.get("/api/v1/files/{id}/taxonomies/{taxonomyId}/history", TaxonomyHistoryReport.class, ctx -> {
            QueryParams.Range range = range(ctx);
            return reports(ctx).getTaxonomyHistory(ctx.pathParam("id"), ctx.pathParam("taxonomyId"),
                ctx.queryParam("filter"), range.from(), range.to(), currency(ctx));
        }).query(FILTER, FROM, TO, CURRENCY, PRICES);

        api.get("/api/v1/files/{id}/transactions", TransactionsPage.class, ctx -> {
            String id = ctx.pathParam("id");
            String filter = ctx.queryParam("filter");
            QueryParams.Range range = range(ctx);
            String currency = currency(ctx);
            Set<String> types = QueryParams.types(ctx.queryParam("type"));
            String securityUuid = ctx.queryParam("securityUuid");
            String plan = ctx.queryParam("plan");
            String search = ctx.queryParam("search");
            String sortBy = QueryParams.lowerEnum("sortBy", ctx.queryParam("sortBy"), "date", QueryParams.TX_SORT_BY);
            String sortDir = QueryParams.lowerEnum("sortDir", ctx.queryParam("sortDir"), "desc", QueryParams.SORT_DIR);
            int limit = intParam(ctx, "limit", 100, 1, QueryParams.MAX_LIMIT);
            int offset = intParam(ctx, "offset", 0, 0, Integer.MAX_VALUE);
            return calculations.getTransactions(
                id, filter, range.from(), range.to(), currency, types, securityUuid, plan, search, sortBy, sortDir, limit, offset);
        }).query(FILTER, LIST_FROM, TO, CURRENCY,
            ApiParam.string("type", "Comma-separated transaction types (e.g. BUY,SELL)"),
            ApiParam.string("securityUuid", "Only transactions of this security"),
            ApiParam.string("plan", "Only bookings of the savings plan with this name (not with a category filter)"),
            ApiParam.string("search", "Text search over security, account, depot and note"),
            ApiParam.oneOf("sortBy", "Sort field", QueryParams.TX_SORT_BY, "date"),
            ApiParam.oneOf("sortDir", "Sort direction", QueryParams.SORT_DIR, "desc"),
            LIMIT, OFFSET);

        api.get("/api/v1/files/{id}/trades", TradesReport.class, ctx -> {
            String status = QueryParams.lowerEnum("status", ctx.queryParam("status"), "all", QueryParams.TRADE_STATUS);
            String sortBy = QueryParams.exactEnum("sortBy", ctx.queryParam("sortBy"), "entryDate", QueryParams.TRADE_SORT_BY);
            String sortDir = QueryParams.lowerEnum("sortDir", ctx.queryParam("sortDir"), "desc", QueryParams.SORT_DIR);
            String result = QueryParams.lowerEnum("result", ctx.queryParam("result"), "all", QueryParams.TRADE_RESULT);
            String lots = QueryParams.lowerEnum("lots", ctx.queryParam("lots"), "combined", QueryParams.TRADE_LOTS);
            return reports(ctx).getTrades(ctx.pathParam("id"), ctx.queryParam("filter"), currency(ctx),
                new TradeQuery(status, result, ctx.queryParam("search"), ctx.queryParam("security"), lots,
                    ctx.queryParam("groupBy"), sortBy, sortDir));
        }).query(FILTER, CURRENCY, PRICES,
            ApiParam.oneOf("status", "Trade status", QueryParams.TRADE_STATUS, "all"),
            ApiParam.oneOf("result", "Only trades with a profit or a loss", QueryParams.TRADE_RESULT, "all"),
            ApiParam.string("search", "Text search over security, ticker and depot"),
            ApiParam.oneOf("lots", "separate: every purchase is a trade of its own", QueryParams.TRADE_LOTS, "combined"),
            ApiParam.string("groupBy", QueryParams.TRADE_GROUP_DOC),
            ApiParam.string("security", "Only trades of this security UUID"),
            ApiParam.oneOf("sortBy", "Sort field", QueryParams.TRADE_SORT_BY, "entryDate"),
            ApiParam.oneOf("sortDir", "Sort direction", QueryParams.SORT_DIR, "desc"));

        api.raw(HandlerType.GET, "/api/v1/files/{id}/export/csv", null, ctx -> {
            String id = ctx.pathParam("id");
            String rawKind = ctx.queryParam("kind");
            if (rawKind == null || rawKind.isBlank()) {
                throw new dev.folio.service.ServiceExceptions.InvalidQueryException(
                    "Missing required query parameter 'kind' (expected one of: account, prices, securities, transactions).");
            }
            String kind = QueryParams.lowerEnum("kind", rawKind, null, QueryParams.CSV_EXPORT_KINDS);
            CsvExport.Result csv = switch (kind) {
                case "transactions" -> {
                    QueryParams.Range range = range(ctx);
                    yield calculations.exportTransactionsCsv(id, ctx.queryParam("filter"), range.from(), range.to(),
                        QueryParams.types(ctx.queryParam("type")), ctx.queryParam("securityUuid"), ctx.queryParam("search"));
                }
                case "account" -> {
                    String uuid = requireParam(ctx, "uuid", "kind=account");
                    QueryParams.Range range = range(ctx);
                    yield calculations.exportAccountCsv(id, uuid, range.from(), range.to());
                }
                case "securities" -> {
                    boolean includeRetired = !"false".equalsIgnoreCase(ctx.queryParam("includeRetired"));
                    yield calculations.exportSecuritiesCsv(id, includeRetired);
                }
                case "prices" -> {
                    String uuid = requireParam(ctx, "uuid", "kind=prices");
                    yield calculations.exportPricesCsv(id, uuid);
                }
                default -> throw new IllegalStateException("Unexpected kind: " + kind);
            };
            download(ctx, csv, "text/csv; charset=utf-8");
        }).query(
            ApiParam.oneOf("kind", "What to export as CSV", QueryParams.CSV_EXPORT_KINDS, null),
            FILTER, LIST_FROM, TO,
            ApiParam.string("uuid", "Account/depot UUID (kind=account) or security UUID (kind=prices)"),
            ApiParam.string("type", "Comma-separated transaction types (kind=transactions)"),
            ApiParam.string("securityUuid", "Only transactions of this security (kind=transactions)"),
            ApiParam.string("search", "Text search over security, account, depot and note (kind=transactions)"),
            ApiParam.bool("includeRetired", "Include retired securities (kind=securities, default true)"))
            .binary("text/csv");

        api.raw(HandlerType.GET, "/api/v1/files/{id}/export/taxonomies", null, ctx ->
            download(ctx, calculations.exportTaxonomies(ctx.pathParam("id"), dev.folio.core.CoreStrings.trimToNull(ctx.queryParam("taxonomyId"))),
                "application/json"))
            .query(ApiParam.string("taxonomyId", "Only this taxonomy (one JSON object); omitted: a list of all"))
            .binary("application/json");

        api.post("/api/v1/files/{id}/quotes/refresh", QuoteRefreshResult.class, ctx -> {
            if (config.readOnly()) {
                throw new dev.folio.service.ServiceExceptions.ReadOnlyException(ErrorCode.READ_ONLY, java.util.Map.of(),
                    "Folio is running in read-only mode (FOLIO_READ_ONLY=true).");
            }
            return quoteUpdates.refreshFile(ctx.pathParam("id"), ctx.queryParam("source"));
        }).query(ApiParam.string("source", "Who asked, recorded in the activity log (default api)"));

        api.get("/api/v1/files/{id}/quotes/status", QuoteStatusReport.class, ctx -> quoteUpdates.status(ctx.pathParam("id")));
    }

    private static void download(Context ctx, CsvExport.Result file, String contentType) {
        String ascii = file.fileName().replaceAll("[^A-Za-z0-9._-]", "_");
        ctx.header("Content-Disposition", "attachment; filename=\"" + ascii + "\"; filename*=UTF-8''"
            + URLEncoder.encode(file.fileName(), StandardCharsets.UTF_8).replace("+", "%20"));
        ctx.header("Cache-Control", "no-store");
        ctx.contentType(contentType);
        ctx.result(file.bytes());
    }

    private CalculationService reports(Context ctx) {
        return calculations.with(QueryParams.prices(ctx.queryParam("prices")));
    }

    /** {@code asOf}, or {@code to} as its alias. */
    private static LocalDate asOfOrTo(Context ctx) {
        LocalDate asOf = date(ctx, "asOf");
        return asOf != null ? asOf : date(ctx, "to");
    }

    private static LocalDate date(Context ctx, String param) {
        return QueryParams.optionalDate(param, ctx.queryParam(param));
    }

    private static QueryParams.Range range(Context ctx) {
        return QueryParams.range(ctx.queryParam("from"), ctx.queryParam("to"));
    }

    private static String currency(Context ctx) {
        return QueryParams.optionalCurrency(ctx.queryParam("currency"));
    }

    private static int intParam(Context ctx, String param, int fallback, int min, int max) {
        return QueryParams.optionalInt(param, ctx.queryParam(param), fallback, min, max);
    }

    private static String requireParam(Context ctx, String param, String context) {
        String val = ctx.queryParam(param);
        if (val == null || val.isBlank()) {
            throw new dev.folio.service.ServiceExceptions.InvalidQueryException(
                "Missing required query parameter '" + param + "' for " + context + ".");
        }
        return val.trim();
    }

    /** Jackson quotes a malformed body in its message, and that body may be the password. */
    private static char[] unlockPassword(Context ctx) {
        try {
            String password = ctx.bodyAsClass(UnlockFileRequest.class).password();
            if (password != null) return password.toCharArray();
        } catch (Exception e) {
            // answered below, without the cause
        }
        throw new InvalidQueryException("Expected a JSON object with 'password'.");
    }
}
