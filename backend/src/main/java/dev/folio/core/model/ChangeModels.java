package dev.folio.core.model;

import com.fasterxml.jackson.databind.JsonNode;
import dev.folio.core.model.WriteModels.WriteWarning;
import dev.folio.core.ops.Doc;
import java.util.List;
import java.util.Map;

/**
 * Changeset envelope: several operations applied atomically with one snapshot and one audit entry.
 */
public final class ChangeModels {

    private ChangeModels() {}

    public record ChangeRequest(
        @Doc(value = "Operation name from folio_describe_operations / GET /api/v1/operations.", required = true)
        String op,
        @Doc("Optional temporary reference such as '$cash'. Later changes may use it wherever a UUID is "
            + "expected; it resolves to the UUID this change created or changed.")
        String ref,
        @Doc(value = "Operation input object.", required = true)
        JsonNode input
    ) {}

    public record ChangesetRequest(
        @Doc("Validate and preview on a copy without writing. Default false.") Boolean dryRun,
        @Doc("Caller label for the audit log and PP's transaction source.") String source,
        @Doc(value = "Changes applied in order, all or nothing.", required = true) List<ChangeRequest> changes
    ) {}

    public record ChangeResult(
        int index,
        String op,
        @Nullable String ref,
        @Nullable String uuid,
        boolean changed,
        Object result
    ) {}

    public record ChangesetResponse(
        String fileId,
        boolean dryRun,
        long revision,
        @Nullable String backupId,
        boolean changed,
        List<ChangeResult> results,
        List<WriteWarning> warnings
    ) {}

    public record OperationInfo(
        String name,
        String description,
        Map<String, Object> inputSchema
    ) {}

    public record OperationsResponse(List<OperationInfo> operations) {}
}
