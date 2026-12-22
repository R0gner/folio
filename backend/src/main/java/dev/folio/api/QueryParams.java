package dev.folio.api;

import dev.folio.api.openapi.ApiParam;
import dev.folio.core.ClientViews;
import dev.folio.core.ErrorCode;
import dev.folio.service.CalculationService.Prices;
import dev.folio.service.ServiceExceptions.InvalidQueryException;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.format.DateTimeParseException;
import java.util.Arrays;
import java.util.LinkedHashSet;
import java.util.Locale;
import java.util.Map;
import java.util.SequencedSet;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * Parsing and validation of read parameters, shared by the REST routes (query strings) and the MCP
 * tools (JSON arguments as text), so both reject the same input with the same message.
 */
public final class QueryParams {

    /** A validated period: either bound may be absent, {@code from} is never after {@code to}. */
    public record Range(LocalDate from, LocalDate to) {}

    /** Far beyond any portfolio, and exact as cents in a double. */
    private static final BigDecimal MAX_AMOUNT = new BigDecimal("1000000000000");
    public static final Set<String> TX_SORT_BY = Set.of(
        "date", "type", "security", "account", "shares", "amount", "fees", "taxes");
    public static final Set<String> TRADE_STATUS = Set.of("all", "open", "closed");
    public static final Set<String> TRADE_RESULT = Set.of("all", "profit", "loss");
    public static final Set<String> TRADE_LOTS = Set.of("combined", "separate");
    public static final String TRADE_GROUP_DOC =
        "Also return the trades in groups with their sums: security, or the id of a taxonomy";
    public static final Set<String> TRADE_SORT_BY = Set.of(
        "entryDate", "exitDate", "security", "shares", "entryValue", "exitValue",
        "profitLoss", "returnPct", "irr", "holdingPeriodDays");
    public static final Set<String> SORT_DIR = Set.of("asc", "desc");
    public static final Set<String> CSV_EXPORT_KINDS = Set.of("transactions", "account", "securities", "prices");
    /** Page sizes: transactions and ledger allow 1..1000, the audit log 1..500. */
    public static final int MAX_LIMIT = 1000;
    public static final int MAX_AUDIT_LIMIT = 500;
    /** Default hits of a security search (providers return thousands for broad queries). */
    public static final int SEARCH_LIMIT = 50;

    public static final ApiParam FILTER = ApiParam.string("filter",
        "all (default), or comma-separated: UUIDs of depots, cash accounts and grouped accounts (GET /client-filters),"
            + " several of them together; and/or taxonomy categories <taxonomyId>:<categoryId>, which narrow them");
    public static final String PERIOD_FROM_DOC = "Start of the period (YYYY-MM-DD): it is valued at the close of this day,"
        + " bookings count from the next day on, like PP. The year 2026 starts on 2025-12-31";
    public static final String LIST_FROM_DOC = "First day of the list (YYYY-MM-DD), inclusive";
    public static final ApiParam FROM = ApiParam.date("from", PERIOD_FROM_DOC);
    public static final ApiParam LIST_FROM = ApiParam.date("from", LIST_FROM_DOC);
    public static final ApiParam TO = ApiParam.date("to", "Last day of the period (YYYY-MM-DD, default today)");
    public static final ApiParam AS_OF = ApiParam.date("asOf", "Valuation day (YYYY-MM-DD, default today)");
    public static final ApiParam GROUP_BY = ApiParam.string("groupBy",
        "Id of a classification (`GET /taxonomies`): adds `grouping`, the positions by its top-level categories");
    public static final ApiParam CURRENCY = ApiParam.string("currency",
        "ISO 4217 reporting currency (default: the file's base currency)");
    public static final Set<String> PRICES_VALUES = Set.of("stored", "live");
    public static final ApiParam PRICES = ApiParam.oneOf("prices",
        "live: also use the quotes GET /live has loaded; without any the same as stored", PRICES_VALUES, "stored");
    public static final Set<String> COST_METHOD_VALUES = Set.of("fifo", "moving_average");
    public static final ApiParam COST_METHOD = ApiParam.oneOf("costMethod",
        "Cost basis method: fifo (default, as in PP) or moving_average", COST_METHOD_VALUES, "fifo");
    public static final ApiParam LIMIT = ApiParam.integer("limit", "Page size", 1, MAX_LIMIT, 100);
    public static final ApiParam OFFSET = ApiParam.integer("offset", "Rows to skip", 0, Integer.MAX_VALUE, 0);
    public static final ApiParam SOURCE = ApiParam.string("source", "Who made the change, for the audit log");
    public static final ApiParam DRY_RUN = ApiParam.bool("dryRun", "Preview without saving");

    public static final ApiParam AMOUNT_TO_INVEST = ApiParam.number("amountToInvest",
        "Money to spread over the positions on top, in the reporting currency with at most 2 decimals; negative to withdraw (default 0)");

    public static final ApiParam INCLUDE_NOT_HELD = ApiParam.bool("includeNotHeld",
        "Give amounts to securities and accounts without a holding, too, as PP does (default true). false: only what is held"
            + " takes part; a category that has to grow and holds nothing gets all that are not retired");

    public static final String BENCHMARKS_DOC = "Up to 3 lines to compare with, comma-separated: uuid of a security, "
        + "depot, cash account or grouped account; '<depotUuid>:with-account' for a depot with its reference account; "
        + "'<taxonomyId>:<categoryId>' for a category; 'all' for the whole portfolio";
    public static final ApiParam BENCHMARKS = ApiParam.string("benchmarks",
        BENCHMARKS_DOC);

    private QueryParams() {}

    public static int optionalInt(String param, String raw, int fallback, int min, int max) {
        if (raw == null || raw.isBlank()) {
            return fallback;
        }
        int val;
        try {
            val = Integer.parseInt(raw.trim());
        } catch (NumberFormatException e) {
            throw new InvalidQueryException("Invalid integer for '" + param + "': " + raw);
        }
        if (val < min || val > max) {
            throw new InvalidQueryException("Parameter '" + param + "' must be between " + min + " and " + max);
        }
        return val;
    }

    /** A signed amount of money with at most two decimals; zero when absent, without trailing zeros. */
    public static BigDecimal amount(String param, String raw) {
        if (raw == null || raw.isBlank()) return BigDecimal.ZERO;
        BigDecimal value;
        try {
            value = new BigDecimal(raw.trim());
        } catch (NumberFormatException e) {
            throw new InvalidQueryException("Invalid amount for '" + param + "': " + raw);
        }
        if (value.signum() == 0) return BigDecimal.ZERO;
        if (value.abs().compareTo(MAX_AMOUNT) > 0) {
            throw new InvalidQueryException("Parameter '" + param + "' must be between -" + MAX_AMOUNT + " and " + MAX_AMOUNT);
        }
        value = value.stripTrailingZeros();
        if (value.scale() > 2) throw new InvalidQueryException("Parameter '" + param + "' has more than 2 decimals: " + raw);
        return value;
    }

    public static LocalDate optionalDate(String param, String raw) {
        if (raw == null || raw.isBlank()) {
            return null;
        }
        try {
            return LocalDate.parse(raw.trim());
        } catch (DateTimeParseException e) {
            throw new InvalidQueryException("Invalid ISO date for '" + param + "': " + raw + " (expected YYYY-MM-DD)");
        }
    }

    /** {@code from}/{@code to}; an inverted period is rejected instead of being rewritten. */
    public static Range range(String rawFrom, String rawTo) {
        LocalDate from = optionalDate("from", rawFrom);
        LocalDate to = optionalDate("to", rawTo);
        if (from != null && to != null && from.isAfter(to)) {
            throw new InvalidQueryException("'from' (" + from + ") must not be after 'to' (" + to + ")");
        }
        return new Range(from, to);
    }

    /** An ISO 4217 code Portfolio Performance knows (upper-cased), or null when absent. */
    public static String optionalCurrency(String raw) {
        if (raw == null || raw.isBlank()) {
            return null;
        }
        String code = raw.trim().toUpperCase(Locale.ROOT);
        if (!code.matches("^[A-Z]{3}$")) {
            throw new InvalidQueryException("Invalid ISO-4217 currency code: " + raw);
        }
        if (!ClientViews.isKnownCurrency(code)) {
            throw new InvalidQueryException(ErrorCode.CURRENCY_UNKNOWN, Map.of("currency", code),
                "Unknown currency code: " + code);
        }
        return code;
    }

    /** One of {@code allowed} (lower case), matched case-insensitively. */
    public static String lowerEnum(String param, String raw, String fallback, Set<String> allowed) {
        if (raw == null || raw.isBlank()) {
            return fallback;
        }
        String normalized = raw.trim().toLowerCase(Locale.ROOT);
        if (!allowed.contains(normalized)) {
            throw invalidValue(param, raw, allowed);
        }
        return normalized;
    }

    /** One of {@code allowed}, matched case-insensitively and returned in its canonical spelling. */
    public static String exactEnum(String param, String raw, String fallback, Set<String> allowed) {
        if (raw == null || raw.isBlank()) {
            return fallback;
        }
        String trimmed = raw.trim();
        for (String candidate : allowed) {
            if (candidate.equalsIgnoreCase(trimmed)) {
                return candidate;
            }
        }
        throw invalidValue(param, raw, allowed);
    }

    /** Comma-separated transaction types, upper-cased. */
    public static Set<String> types(String raw) {
        if (raw == null || raw.isBlank()) {
            return Set.of();
        }
        return Arrays.stream(raw.split(","))
            .map(String::trim)
            .filter(s -> !s.isEmpty())
            .map(s -> s.toUpperCase(Locale.ROOT))
            .collect(Collectors.toSet());
    }

    public static Prices prices(String raw) {
        return "live".equals(lowerEnum("prices", raw, "stored", PRICES_VALUES)) ? Prices.LIVE : Prices.STORED;
    }

    /** Comma-separated UUIDs, each once, in the order given. */
    public static SequencedSet<String> uuids(String raw) {
        if (raw == null || raw.isBlank()) {
            return new LinkedHashSet<>();
        }
        return Arrays.stream(raw.split(",")).map(String::trim).filter(s -> !s.isEmpty())
            .collect(Collectors.toCollection(LinkedHashSet::new));
    }

    public static String optionalText(String raw) {
        return raw == null || raw.isBlank() ? null : raw.trim();
    }

    private static InvalidQueryException invalidValue(String param, String raw, Set<String> allowed) {
        return new InvalidQueryException(
            "Invalid value for '" + param + "': " + raw + " (allowed: " + String.join(", ", allowed.stream().sorted().toList()) + ")");
    }
}
