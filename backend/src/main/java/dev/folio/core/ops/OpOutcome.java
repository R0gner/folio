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
 */
public record OpOutcome(String uuid, Object result, boolean changed, String summary, List<String> affected) {

    public static OpOutcome changed(String uuid, Object result, String summary) {
        return new OpOutcome(uuid, result, true, summary, List.of());
    }

    public static OpOutcome unchanged(String uuid, Object result, String summary) {
        return new OpOutcome(uuid, result, false, summary, List.of());
    }

    public OpOutcome withAffected(List<String> uuids) {
        return new OpOutcome(uuid, result, changed, summary, List.copyOf(uuids));
    }
}
