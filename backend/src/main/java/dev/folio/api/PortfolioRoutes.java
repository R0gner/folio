package dev.folio.api;

import dev.folio.core.ErrorCode;
import dev.folio.service.CalculationService;
import dev.folio.service.FolioConfig;
import dev.folio.service.PortfolioRegistry;
import dev.folio.service.QuoteUpdateService;
import io.javalin.Javalin;
import io.javalin.http.Context;
import java.time.LocalDate;
import java.util.List;
import java.util.Set;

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

    public record FilesResponse(List<PortfolioRegistry.FileSummary> files) {}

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

    public void register(Javalin app) {
        app.get("/api/v1/health", ctx -> ctx.json(new HealthResponse(
            "ok",
            FolioConfig.VERSION,
            FolioConfig.PP_CORE_VERSION,
            config.authMode(),
            config.readOnly(),
            registry.count()
        )));

        app.get("/api/v1/files", ctx -> ctx.json(new FilesResponse(registry.listFiles())));

        app.get("/api/v1/files/{id}/accounts", ctx -> {
            String id = ctx.pathParam("id");
            LocalDate asOf = asOfOrTo(ctx);
            String currency = currency(ctx);
            ctx.json(calculations.getAccounts(id, asOf, currency));
        });

        app.get("/api/v1/files/{id}/accounts/{uuid}/ledger", ctx -> {
            String id = ctx.pathParam("id");
            String uuid = ctx.pathParam("uuid");
            LocalDate asOf = date(ctx, "asOf");
            String currency = currency(ctx);
            int limit = intParam(ctx, "limit", 100, 1, QueryParams.MAX_LIMIT);
            int offset = intParam(ctx, "offset", 0, 0, Integer.MAX_VALUE);
            ctx.json(calculations.getLedger(id, uuid, asOf, currency, limit, offset));
        });

        app.get("/api/v1/files/{id}/overview", ctx -> {
            String id = ctx.pathParam("id");
            String filter = ctx.queryParam("filter");
            QueryParams.Range range = range(ctx);
            String currency = currency(ctx);
            ctx.json(calculations.getOverview(id, filter, range.from(), range.to(), currency));
        });

        app.get("/api/v1/files/{id}/holdings", ctx -> {
            String id = ctx.pathParam("id");
            String filter = ctx.queryParam("filter");
            LocalDate asOf = asOfOrTo(ctx);
            String currency = currency(ctx);
            boolean includeZero = "true".equalsIgnoreCase(ctx.queryParam("includeZero"))
                || "true".equalsIgnoreCase(ctx.queryParam("includeClosed"));
            ctx.json(calculations.getHoldings(id, filter, asOf, currency, includeZero));
        });

        app.get("/api/v1/files/{id}/performance", ctx -> {
            String id = ctx.pathParam("id");
            String filter = ctx.queryParam("filter");
            QueryParams.Range range = range(ctx);
            String currency = currency(ctx);
            ctx.json(calculations.getPerformance(id, filter, range.from(), range.to(), currency));
        });

        app.get("/api/v1/files/{id}/instruments", ctx -> {
            String id = ctx.pathParam("id");
            boolean includeRetired = !"false".equalsIgnoreCase(ctx.queryParam("includeRetired"));
            ctx.json(calculations.getInstruments(id, includeRetired));
        });

        app.get("/api/v1/files/{id}/instruments/{uuid}", ctx -> {
            String id = ctx.pathParam("id");
            String uuid = ctx.pathParam("uuid");
            String filter = ctx.queryParam("filter");
            QueryParams.Range range = range(ctx);
            String currency = currency(ctx);
            ctx.json(calculations.getInstrumentDetail(id, uuid, filter, range.from(), range.to(), currency));
        });

        app.get("/api/v1/files/{id}/dividends", ctx -> {
            String id = ctx.pathParam("id");
            String filter = ctx.queryParam("filter");
            QueryParams.Range range = range(ctx);
            String currency = currency(ctx);
            ctx.json(calculations.getDividends(id, filter, range.from(), range.to(), currency));
        });

        app.get("/api/v1/files/{id}/watchlists", ctx -> ctx.json(calculations.getWatchlists(ctx.pathParam("id"))));
        app.get("/api/v1/files/{id}/reporting-periods",
            ctx -> ctx.json(calculations.getReportingPeriods(ctx.pathParam("id"))));
        app.get("/api/v1/files/{id}/plans", ctx -> ctx.json(calculations.getPlans(ctx.pathParam("id"))));
        app.get("/api/v1/files/{id}/attributes", ctx -> ctx.json(calculations.getAttributes(ctx.pathParam("id"))));

        app.get("/api/v1/files/{id}/taxonomies", ctx -> {
            String id = ctx.pathParam("id");
            String filter = ctx.queryParam("filter");
            LocalDate asOf = asOfOrTo(ctx);
            String currency = currency(ctx);
            ctx.json(calculations.getTaxonomies(id, filter, asOf, currency));
        });

        app.get("/api/v1/files/{id}/taxonomies/{taxonomyId}/history", ctx -> {
            String id = ctx.pathParam("id");
            String taxonomyId = ctx.pathParam("taxonomyId");
            String filter = ctx.queryParam("filter");
            QueryParams.Range range = range(ctx);
            String currency = currency(ctx);
            ctx.json(calculations.getTaxonomyHistory(id, taxonomyId, filter, range.from(), range.to(), currency));
        });

        app.get("/api/v1/files/{id}/transactions", ctx -> {
            String id = ctx.pathParam("id");
            String filter = ctx.queryParam("filter");
            QueryParams.Range range = range(ctx);
            String currency = currency(ctx);
            Set<String> types = QueryParams.types(ctx.queryParam("type"));
            String securityUuid = ctx.queryParam("securityUuid");
            String search = ctx.queryParam("search");
            String sortBy = QueryParams.lowerEnum("sortBy", ctx.queryParam("sortBy"), "date", QueryParams.TX_SORT_BY);
            String sortDir = QueryParams.lowerEnum("sortDir", ctx.queryParam("sortDir"), "desc", QueryParams.SORT_DIR);
            int limit = intParam(ctx, "limit", 100, 1, QueryParams.MAX_LIMIT);
            int offset = intParam(ctx, "offset", 0, 0, Integer.MAX_VALUE);
            ctx.json(calculations.getTransactions(
                id, filter, range.from(), range.to(), currency, types, securityUuid, search, sortBy, sortDir, limit, offset));
        });

        app.get("/api/v1/files/{id}/trades", ctx -> {
            String id = ctx.pathParam("id");
            String filter = ctx.queryParam("filter");
            String currency = currency(ctx);
            String status = QueryParams.lowerEnum("status", ctx.queryParam("status"), "all", QueryParams.TRADE_STATUS);
            String security = ctx.queryParam("security");
            String sortBy = QueryParams.exactEnum("sortBy", ctx.queryParam("sortBy"), "entryDate", QueryParams.TRADE_SORT_BY);
            String sortDir = QueryParams.lowerEnum("sortDir", ctx.queryParam("sortDir"), "desc", QueryParams.SORT_DIR);
            ctx.json(calculations.getTrades(id, filter, currency, status, security, sortBy, sortDir));
        });

        app.post("/api/v1/files/{id}/quotes/refresh", ctx -> {
            if (config.readOnly()) {
                throw new dev.folio.service.ServiceExceptions.ReadOnlyException(ErrorCode.READ_ONLY, java.util.Map.of(),
                    "Folio is running in read-only mode (FOLIO_READ_ONLY=true).");
            }
            String id = ctx.pathParam("id");
            ctx.json(quoteUpdates.refreshFile(id));
        });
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
}
