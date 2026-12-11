package dev.folio.core;

import java.util.Locale;

public final class CoreStrings {

    private CoreStrings() {}

    /** Blank to null, otherwise unchanged. Used for values read from the client. */
    public static String blankToNull(String value) {
        return (value == null || value.isBlank()) ? null : value;
    }

    /** Blank to null, otherwise trimmed. Used for values written into the client. */
    public static String trimToNull(String value) {
        return (value == null || value.isBlank()) ? null : value.trim();
    }

    public static boolean containsIgnoreCase(String value, String lowerNeedle) {
        return value != null && value.toLowerCase(Locale.ROOT).contains(lowerNeedle);
    }
}
