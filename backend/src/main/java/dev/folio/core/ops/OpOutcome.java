package dev.folio.core.ops;

import java.util.List;

/**
 * Result of one applied operation.
 *
 * @param uuid      the entity the operation created or changed (bound to the change's {@code ref})
 * @param result    operation-specific response record
 * @param changed   false when the operation turned out to be a no-op (e.g. every transaction a duplicate)
 * @param summary   one line for the audit log
 * @param affected  UUIDs recorded in the audit entry (created/deleted transactions)
 * @param target    display name of the entity the operation touched, for the activity log (may be null)
 * @param fields    input fields whose value actually changed (update operations; empty otherwise)
 * @param count     number of items the operation touched (prices, transactions, ...; null when not countable)
 * @param values    old and new value of each changed field (update operations that record them; empty otherwise)
 */
public record OpOutcome(String uuid, Object result, boolean changed, String summary, List<String> affected,
                        String target, List<String> fields, Integer count, List<FieldChange> values) {

    public OpOutcome {
        affected = affected == null ? List.of() : List.copyOf(affected);
        fields = fields == null ? List.of() : List.copyOf(fields);
        values = values == null ? List.of() : List.copyOf(values);
    }

    public static OpOutcome changed(String uuid, Object result, String summary) {
        return new OpOutcome(uuid, result, true, summary, List.of(), null, List.of(), null, List.of());
    }

    public static OpOutcome unchanged(String uuid, Object result, String summary) {
        return new OpOutcome(uuid, result, false, summary, List.of(), null, List.of(), null, List.of());
    }

    public OpOutcome withAffected(List<String> uuids) {
        return new OpOutcome(uuid, result, changed, summary, uuids, target, fields, count, values);
    }

    /** Names the entity the operation touched, as shown in the activity log. */
    public OpOutcome on(String targetName) {
        return new OpOutcome(uuid, result, changed, summary, affected, targetName, fields, count, values);
    }

    public OpOutcome withFields(List<String> changedFields) {
        return new OpOutcome(uuid, result, changed, summary, affected, target, changedFields, count, values);
    }

    /** Records old and new values; their names join {@code fields}. */
    public OpOutcome withValues(List<FieldChange> changes) {
        java.util.LinkedHashSet<String> names = new java.util.LinkedHashSet<>(fields);
        changes.forEach(c -> names.add(c.field()));
        return new OpOutcome(uuid, result, changed, summary, affected, target, List.copyOf(names), count, changes);
    }

    public OpOutcome withCount(int n) {
        return new OpOutcome(uuid, result, changed, summary, affected, target, fields, n, values);
    }
}
