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

    /** One change per key whose value differs between the two snapshots (same keys, in {@code before}'s order). */
    public static java.util.List<FieldChange> between(java.util.Map<String, ?> before, java.util.Map<String, ?> after) {
        return before.keySet().stream()
            .filter(k -> !java.util.Objects.equals(before.get(k), after.get(k)))
            .map(k -> of(k, before.get(k), after.get(k)))
            .toList();
    }

    /** Names of the entities in {@code after} but not in {@code before}, comma separated; null when none. */
    public static @Nullable String added(java.util.List<String> before, java.util.List<String> after) {
        java.util.List<String> names = after.stream().filter(n -> !before.contains(n)).toList();
        return names.isEmpty() ? null : String.join(", ", names);
    }

    private static @Nullable String cut(@Nullable Object value) {
        if (value == null) return null;
        String s = value.toString();
        return s.length() <= MAX_LENGTH ? s : s.substring(0, MAX_LENGTH - 1) + "…";
    }
}
