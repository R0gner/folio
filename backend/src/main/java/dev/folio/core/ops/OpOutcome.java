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
 */
public record OpOutcome(String uuid, Object result, boolean changed, String summary, List<String> affected,
                        String target, List<String> fields, Integer count) {

    public OpOutcome {
        affected = affected == null ? List.of() : List.copyOf(affected);
        fields = fields == null ? List.of() : List.copyOf(fields);
    }

    public static OpOutcome changed(String uuid, Object result, String summary) {
        return new OpOutcome(uuid, result, true, summary, List.of(), null, List.of(), null);
    }

    public static OpOutcome unchanged(String uuid, Object result, String summary) {
        return new OpOutcome(uuid, result, false, summary, List.of(), null, List.of(), null);
    }

    public OpOutcome withAffected(List<String> uuids) {
        return new OpOutcome(uuid, result, changed, summary, uuids, target, fields, count);
    }

    /** Names the entity the operation touched, as shown in the activity log. */
    public OpOutcome on(String targetName) {
        return new OpOutcome(uuid, result, changed, summary, affected, targetName, fields, count);
    }

    public OpOutcome withFields(List<String> changedFields) {
        return new OpOutcome(uuid, result, changed, summary, affected, target, changedFields, count);
    }

    public OpOutcome withCount(int n) {
        return new OpOutcome(uuid, result, changed, summary, affected, target, fields, n);
    }
}
