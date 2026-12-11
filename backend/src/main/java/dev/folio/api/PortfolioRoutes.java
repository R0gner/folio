package dev.folio.api;

import dev.folio.service.CalculationService;
import dev.folio.service.FolioConfig;
import dev.folio.service.PortfolioRegistry;
import dev.folio.service.QuoteUpdateService;
import dev.folio.service.ServiceExceptions.InvalidQueryException;
import io.javalin.Javalin;
import io.javalin.http.Context;
import java.time.LocalDate;
import java.time.format.DateTimeParseException;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.stream.Collectors;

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

    private static final Set<String> ALLOWED_TX_SORT_BY = Set.of(
        "date", "type", "security", "account", "shares", "amount", "fees", "taxes"
    );
    private static final Set<String> ALLOWED_TRADE_STATUS = Set.of("all", "open", "closed");
    private static final Set<String> ALLOWED_TRADE_SORT_BY = Set.of(
        "entryDate", "exitDate", "security", "shares", "entryValue", "exitValue",
        "profitLoss", "returnPct", "irr", "holdingPeriodDays"
    );
    private static final Set<String> ALLOWED_SORT_DIR = Set.of("asc", "desc");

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
            LocalDate asOf = parseOptionalDate(ctx, "asOf", parseOptionalDate(ctx, "to", null));
            String currency = parseOptionalCurrency(ctx);
            ctx.json(calculations.getAccounts(id, asOf, currency));
        });

        app.get("/api/v1/files/{id}/accounts/{uuid}/ledger", ctx -> {
            String id = ctx.pathParam("id");
            String uuid = ctx.pathParam("uuid");
            LocalDate asOf = parseOptionalDate(ctx, "asOf", null);
            String currency = parseOptionalCurrency(ctx);
            int limit = parseOptionalInt(ctx, "limit", 100, 1, 1000);
            int offset = parseOptionalInt(ctx, "offset", 0, 0, Integer.MAX_VALUE);
            ctx.json(calculations.getLedger(id, uuid, asOf, currency, limit, offset));
        });

        app.get("/api/v1/files/{id}/overview", ctx -> {
            String id = ctx.pathParam("id");
            String filter = ctx.queryParam("filter");
            LocalDate from = parseOptionalDate(ctx, "from", null);
            LocalDate to = parseOptionalDate(ctx, "to", null);
            String currency = parseOptionalCurrency(ctx);
            ctx.json(calculations.getOverview(id, filter, from, to, currency));
        });

        app.get("/api/v1/files/{id}/holdings", ctx -> {
            String id = ctx.pathParam("id");
            String filter = ctx.queryParam("filter");
            LocalDate asOf = parseOptionalDate(ctx, "asOf", parseOptionalDate(ctx, "to", null));
            String currency = parseOptionalCurrency(ctx);
            boolean includeZero = "true".equalsIgnoreCase(ctx.queryParam("includeZero"))
                || "true".equalsIgnoreCase(ctx.queryParam("includeClosed"));
            ctx.json(calculations.getHoldings(id, filter, asOf, currency, includeZero));
        });

        app.get("/api/v1/files/{id}/performance", ctx -> {
            String id = ctx.pathParam("id");
            String filter = ctx.queryParam("filter");
            LocalDate from = parseOptionalDate(ctx, "from", null);
            LocalDate to = parseOptionalDate(ctx, "to", null);
            String currency = parseOptionalCurrency(ctx);
            ctx.json(calculations.getPerformance(id, filter, from, to, currency));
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
            LocalDate from = parseOptionalDate(ctx, "from", null);
            LocalDate to = parseOptionalDate(ctx, "to", null);
            String currency = parseOptionalCurrency(ctx);
            ctx.json(calculations.getInstrumentDetail(id, uuid, filter, from, to, currency));
        });

        app.get("/api/v1/files/{id}/dividends", ctx -> {
            String id = ctx.pathParam("id");
            String filter = ctx.queryParam("filter");
            LocalDate from = parseOptionalDate(ctx, "from", null);
            LocalDate to = parseOptionalDate(ctx, "to", null);
            String currency = parseOptionalCurrency(ctx);
            ctx.json(calculations.getDividends(id, filter, from, to, currency));
        });

        app.get("/api/v1/files/{id}/taxonomies", ctx -> {
            String id = ctx.pathParam("id");
            String filter = ctx.queryParam("filter");
            LocalDate asOf = parseOptionalDate(ctx, "asOf", parseOptionalDate(ctx, "to", null));
            String currency = parseOptionalCurrency(ctx);
            ctx.json(calculations.getTaxonomies(id, filter, asOf, currency));
        });

        app.get("/api/v1/files/{id}/taxonomies/{taxonomyId}/history", ctx -> {
            String id = ctx.pathParam("id");
            String taxonomyId = ctx.pathParam("taxonomyId");
            String filter = ctx.queryParam("filter");
            LocalDate from = parseOptionalDate(ctx, "from", null);
            LocalDate to = parseOptionalDate(ctx, "to", null);
            String currency = parseOptionalCurrency(ctx);
            ctx.json(calculations.getTaxonomyHistory(id, taxonomyId, filter, from, to, currency));
        });

        app.get("/api/v1/files/{id}/transactions", ctx -> {
            String id = ctx.pathParam("id");
            String filter = ctx.queryParam("filter");
            LocalDate from = parseOptionalDate(ctx, "from", null);
            LocalDate to = parseOptionalDate(ctx, "to", null);
            String currency = parseOptionalCurrency(ctx);
            Set<String> types = parseTypes(ctx.queryParam("type"));
            String securityUuid = ctx.queryParam("securityUuid");
            String search = ctx.queryParam("search");
            String sortBy = parseEnumParam(ctx, "sortBy", "date", ALLOWED_TX_SORT_BY);
            String sortDir = parseEnumParam(ctx, "sortDir", "desc", ALLOWED_SORT_DIR);
            int limit = parseOptionalInt(ctx, "limit", 100, 1, 1000);
            int offset = parseOptionalInt(ctx, "offset", 0, 0, Integer.MAX_VALUE);
            ctx.json(calculations.getTransactions(
                id, filter, from, to, currency, types, securityUuid, search, sortBy, sortDir, limit, offset));
        });

        app.get("/api/v1/files/{id}/trades", ctx -> {
            String id = ctx.pathParam("id");
            String filter = ctx.queryParam("filter");
            String currency = parseOptionalCurrency(ctx);
            String status = parseEnumParam(ctx, "status", "all", ALLOWED_TRADE_STATUS);
            String security = ctx.queryParam("security");
            String sortBy = parseExactEnumParam(ctx, "sortBy", "entryDate", ALLOWED_TRADE_SORT_BY);
            String sortDir = parseEnumParam(ctx, "sortDir", "desc", ALLOWED_SORT_DIR);
            ctx.json(calculations.getTrades(id, filter, currency, status, security, sortBy, sortDir));
        });

        app.post("/api/v1/files/{id}/quotes/refresh", ctx -> {
            if (config.readOnly()) {
                throw new dev.folio.service.ServiceExceptions.ReadOnlyException(
                    "Folio is running in read-only mode (FOLIO_READ_ONLY=true).");
            }
            String id = ctx.pathParam("id");
            ctx.json(quoteUpdates.refreshFile(id));
        });
    }

    private static LocalDate parseOptionalDate(Context ctx, String param, LocalDate fallback) {
        String raw = ctx.queryParam(param);
        if (raw == null || raw.isBlank()) {
            return fallback;
        }
        try {
            return LocalDate.parse(raw.trim());
        } catch (DateTimeParseException e) {
            throw new InvalidQueryException("Invalid ISO date for '" + param + "': " + raw + " (expected YYYY-MM-DD)");
        }
    }

    private static String parseOptionalCurrency(Context ctx) {
        String raw = ctx.queryParam("currency");
        if (raw == null || raw.isBlank()) {
            return null;
        }
        String trimmed = raw.trim().toUpperCase(Locale.ROOT);
        if (!trimmed.matches("^[A-Z]{3}$")) {
            throw new InvalidQueryException("Invalid ISO-4217 currency code: " + raw);
        }
        return trimmed;
    }

    private static Set<String> parseTypes(String raw) {
        if (raw == null || raw.isBlank()) {
            return Set.of();
        }
        return Arrays.stream(raw.split(","))
            .map(String::trim)
            .filter(s -> !s.isEmpty())
            .map(s -> s.toUpperCase(Locale.ROOT))
            .collect(Collectors.toSet());
    }

    private static String parseEnumParam(Context ctx, String param, String fallback, Set<String> allowed) {
        String raw = ctx.queryParam(param);
        if (raw == null || raw.isBlank()) {
            return fallback;
        }
        String normalized = raw.trim().toLowerCase(Locale.ROOT);
        if (!allowed.contains(normalized)) {
            throw new InvalidQueryException(
                "Invalid value for '" + param + "': " + raw + " (allowed: " + String.join(", ", allowed) + ")");
        }
        return normalized;
    }

    private static String parseExactEnumParam(Context ctx, String param, String fallback, Set<String> allowed) {
        String raw = ctx.queryParam(param);
        if (raw == null || raw.isBlank()) {
            return fallback;
        }
        String trimmed = raw.trim();
        for (String candidate : allowed) {
            if (candidate.equalsIgnoreCase(trimmed)) {
                return candidate;
            }
        }
        throw new InvalidQueryException(
            "Invalid value for '" + param + "': " + raw + " (allowed: " + String.join(", ", allowed) + ")");
    }

    private static int parseOptionalInt(Context ctx, String param, int fallback, int min, int max) {
        String raw = ctx.queryParam(param);
        if (raw == null || raw.isBlank()) {
            return fallback;
        }
        try {
            int val = Integer.parseInt(raw.trim());
            if (val < min || val > max) {
                throw new InvalidQueryException("Query parameter '" + param + "' must be between " + min + " and " + max);
            }
            return val;
        } catch (NumberFormatException e) {
            throw new InvalidQueryException("Invalid integer for '" + param + "': " + raw);
        }
    }
}
