package dev.folio.core;

/**
 * Stable codes of non-fatal write warnings. Warnings carry {@code code} + {@code params} so the web UI
 * translates {@code warnings.<id>} (frontend/src/i18n); {@code message} stays English for agents and logs.
 * Every code needs a key in each locale (QuoteSourcesTest guards it).
 */
public enum WarningCode {
    DUPLICATE_TRANSACTION("duplicate-transaction"),
    NEGATIVE_SHARES("negative-shares"),
    NO_NEW_QUOTES("no-new-quotes");

    private final String id;

    WarningCode(String id) {
        this.id = id;
    }

    public String id() {
        return id;
    }
}
