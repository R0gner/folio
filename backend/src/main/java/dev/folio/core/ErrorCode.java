package dev.folio.core;

/**
 * Stable codes of errors a user can see. The API sends {@code code} + {@code params} in the problem
 * body and the web UI translates {@code errors.<id>} (frontend/src/i18n), so messages appear in the
 * user's language; the English exception message stays for agents (MCP) and logs.
 * Every code needs a key in each locale (QuoteSourcesTest / ErrorCodesTest guard it).
 */
public enum ErrorCode {
    READ_ONLY("read-only"),
    FILE_NOT_FOUND("file-not-found"),
    FILE_CHANGED("file-changed"),
    FILE_MISSING("file-missing"),
    FILE_UNREADABLE("file-unreadable"),
    FILE_UNAVAILABLE("file-unavailable"),
    FILE_EXISTS("file-exists"),
    FILE_NAME_INVALID("file-name-invalid"),
    FILE_INVALID("file-invalid"),
    FILE_ENCRYPTED("file-encrypted"),
    FILE_LOCKED("file-locked"),
    FILE_PASSWORD_WRONG("file-password-wrong"),
    FILE_PASSWORD_ATTEMPTS("file-password-attempts"),
    FILE_TOO_LARGE("file-too-large"),
    ACCOUNT_NOT_FOUND("account-not-found"),
    ACCOUNT_EXISTS("account-exists"),
    DEPOT_EXISTS("depot-exists"),
    ACCOUNT_CURRENCY_LOCKED("account-currency-locked"),
    ACCOUNT_HAS_TRANSACTIONS("account-has-transactions"),
    ACCOUNT_IS_REFERENCE("account-is-reference"),
    ACCOUNT_IN_PLAN("account-in-plan"),
    DEPOT_HAS_TRANSACTIONS("depot-has-transactions"),
    BATCH_VALIDATION_FAILED("batch-validation-failed"),
    INVALID_INPUT("invalid-input"),
    DUPLICATE_TRANSACTION("duplicate-transaction"),
    INSTRUMENT_NOT_FOUND("instrument-not-found"),
    BENCHMARK_NOT_FOUND("benchmark-not-found"),
    TAXONOMY_NOT_FOUND("taxonomy-not-found"),
    FILTER_NOT_FOUND("filter-not-found"),
    CLIENT_FILTER_NOT_FOUND("client-filter-not-found"),
    FILTER_CATEGORY_NOT_FOUND("filter-category-not-found"),
    TAXONOMY_EXISTS("taxonomy-exists"),
    TAXONOMY_FILE_INVALID("taxonomy-file-invalid"),
    CATEGORY_EXISTS("category-exists"),
    TRANSACTION_NOT_FOUND("transaction-not-found"),
    BACKUP_NOT_FOUND("backup-not-found"),
    WATCHLIST_EXISTS("watchlist-exists"),
    WATCHLIST_NOT_FOUND("watchlist-not-found"),
    CURRENCY_UNKNOWN("currency-unknown"),
    PERIOD_INVALID("period-invalid"),
    PERIOD_NOT_LISTED("period-not-listed"),
    RULES_EMPTY("rules-empty"),
    RULES_CHANGED("rules-changed"),
    KEYS_CHANGED("keys-changed"),
    DASHBOARDS_CHANGED("dashboards-changed"),
    DASHBOARDS_UNREADABLE("dashboards-unreadable"),
    DASHBOARDS_LIMIT("dashboards-limit"),
    DASHBOARD_NAME_INVALID("dashboard-name-invalid"),
    DASHBOARD_WIDGETS_LIMIT("dashboard-widgets-limit"),
    ATTRIBUTE_LINK_INVALID("attribute-link-invalid"),
    INSTRUMENT_EXISTS("instrument-exists"),
    INSTRUMENT_CURRENCY_LOCKED("instrument-currency-locked"),
    INSTRUMENT_HAS_TRANSACTIONS("instrument-has-transactions"),
    INSTRUMENT_IN_PLAN("instrument-in-plan"),
    PLAN_NOT_FOUND("plan-not-found"),
    PLAN_FEES_UNSUPPORTED("plan-fees-unsupported"),
    SEARCH_OFFER_INVALID("search-offer-invalid"),
    SEARCH_OFFER_GONE("search-offer-gone"),
    SEARCH_HIT_NOT_FOUND("search-hit-not-found"),
    SEARCH_SOURCE_UNAVAILABLE("search-source-unavailable"),
    SEARCH_CURRENCY_REQUIRED("search-currency-required"),
    SEARCH_CURRENCY_MISMATCH("search-currency-mismatch"),
    QUOTE_SOURCE_EMPTY("quote-source-empty"),
    QUOTE_SOURCE_PRICE_DIFFERS("quote-source-price-differs"),
    QUOTE_SOURCE_UNKNOWN("quote-source-unknown"),
    QUOTE_KEY_EMPTY("quote-key-empty"),
    PREFS_NO_KEYS("prefs-no-keys"),
    PREFS_INVALID("prefs-invalid"),
    PREFS_TOO_LARGE("prefs-too-large"),
    PP_LOGIN_NO_CODE("pp-login-no-code"),
    PP_LOGIN_FAILED("pp-login-failed"),
    PP_LOGIN_UNAVAILABLE("pp-login-unavailable"),
    CREDENTIALS_NOT_SAVED("credentials-not-saved"),
    QUOTE_CHECK_NO_SECURITY("quote-check-no-security"),
    CSV_EMPTY("csv-empty"),
    IMPORT_PREVIEW_OUTDATED("import-preview-outdated"),
    REQUEST_TOO_LARGE("request-too-large"),
    STORAGE_FAILED("storage-failed"),
    INTERNAL_ERROR("internal-error");

    private final String id;

    ErrorCode(String id) {
        this.id = id;
    }

    public String id() {
        return id;
    }
}
