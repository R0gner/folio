package dev.folio.core.ops;

import dev.folio.core.CoreErrors.CoreValidationException;

/** Small input checks shared by operations. */
public final class Inputs {

    private Inputs() {}

    public static String required(String value, String field) {
        if (value == null || value.isBlank()) {
            throw new CoreValidationException("'" + field + "' is required.");
        }
        return value.trim();
    }

    public static <T> T required(T value, String field) {
        if (value == null) {
            throw new CoreValidationException("'" + field + "' is required.");
        }
        return value;
    }
}
