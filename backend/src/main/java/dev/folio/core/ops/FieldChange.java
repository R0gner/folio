package dev.folio.core.ops;

import dev.folio.core.model.Nullable;

/**
 * One field an update operation changed, with the value before and after (shown as "old → new" in the activity
 * log). Long values are cut to {@link #MAX_LENGTH} characters so audit lines stay small.
 */
public record FieldChange(String field, @Nullable String from, @Nullable String to) {

    public static final int MAX_LENGTH = 200;

    public static FieldChange of(String field, @Nullable Object from, @Nullable Object to) {
        return new FieldChange(field, cut(from), cut(to));
    }

    private static @Nullable String cut(@Nullable Object value) {
        if (value == null) return null;
        String s = value.toString();
        return s.length() <= MAX_LENGTH ? s : s.substring(0, MAX_LENGTH - 1) + "…";
    }
}
