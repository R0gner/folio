package dev.folio.api;

import dev.folio.core.ClientViews;
import dev.folio.core.ErrorCode;
import dev.folio.service.ServiceExceptions.InvalidQueryException;
import java.time.LocalDate;
import java.time.format.DateTimeParseException;
import java.util.Arrays;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * Parsing and validation of read parameters, shared by the REST routes (query strings) and the MCP
 * tools (JSON arguments as text), so both reject the same input with the same message.
 */
public final class QueryParams {

    /** A validated period: either bound may be absent, {@code from} is never after {@code to}. */
    public record Range(LocalDate from, LocalDate to) {}

    public static final Set<String> TX_SORT_BY = Set.of(
        "date", "type", "security", "account", "shares", "amount", "fees", "taxes");
    public static final Set<String> TRADE_STATUS = Set.of("all", "open", "closed");
    public static final Set<String> TRADE_SORT_BY = Set.of(
        "entryDate", "exitDate", "security", "shares", "entryValue", "exitValue",
        "profitLoss", "returnPct", "irr", "holdingPeriodDays");
    public static final Set<String> SORT_DIR = Set.of("asc", "desc");
    /** Page sizes: transactions and ledger allow 1..1000, the audit log 1..500. */
    public static final int MAX_LIMIT = 1000;
    public static final int MAX_AUDIT_LIMIT = 500;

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

    private static InvalidQueryException invalidValue(String param, String raw, Set<String> allowed) {
        return new InvalidQueryException(
            "Invalid value for '" + param + "': " + raw + " (allowed: " + String.join(", ", allowed.stream().sorted().toList()) + ")");
    }
}
