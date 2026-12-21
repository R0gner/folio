package dev.folio.service;

import dev.folio.core.CodedException;
import dev.folio.core.ConsistencyChecks;
import dev.folio.core.ErrorCode;
import dev.folio.core.Invariants;
import dev.folio.core.JsonInputErrors;
import dev.folio.core.JsonInputs;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.fasterxml.jackson.databind.node.TextNode;
import dev.folio.core.CoreErrors.CoreDuplicateException;
import dev.folio.core.CoreErrors.CoreNotFoundException;
import dev.folio.core.CoreErrors.CoreValidationException;
import dev.folio.core.PortfolioClientAdapter;
import dev.folio.core.model.ChangeModels.ChangeRequest;
import dev.folio.core.model.ChangeModels.ChangeResult;
import dev.folio.core.model.ChangeModels.ChangesetRequest;
import dev.folio.core.model.ChangeModels.ChangesetResponse;
import dev.folio.core.model.ChangeModels.OperationInfo;
import dev.folio.core.model.WriteModels.WriteWarning;
import dev.folio.core.ops.JsonSchemas;
import dev.folio.core.ops.OpContext;
import dev.folio.core.ops.OpOutcome;
import dev.folio.core.ops.Operation;
import dev.folio.core.ops.OperationCatalog;
import dev.folio.service.ServiceExceptions.DuplicateConflictException;
import dev.folio.service.ServiceExceptions.OptimisticLockConflictException;
import dev.folio.service.ServiceExceptions.PortfolioNotFoundException;
import dev.folio.service.ServiceExceptions.ReadOnlyException;
import dev.folio.service.ServiceExceptions.ValidationException;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.file.Files;
import java.nio.file.NoSuchFileException;
import java.nio.file.Path;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Iterator;
import java.util.List;
import java.util.function.BiConsumer;
import java.util.function.Consumer;
import java.util.function.Function;
import java.util.function.Supplier;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;
import name.abuchen.portfolio.model.Client;

/**
 * The single place where Folio mutates a portfolio file. Every write (REST, MCP, import) runs as a
 * changeset of catalog operations through {@link #execute}:
 *
 * <ol>
 *   <li>read-only gate (commits only)</li>
 *   <li>operations that need the network fetch it now ({@link Operation#preparation}), before any lock</li>
 *   <li>preview: load a throwaway copy of the file (byte-identical to the loaded state, checked by SHA-256)
 *       and apply every change to it. Invalid input fails here, before anything is touched. A dry run
 *       returns this preview.</li>
 *   <li>if the preview changed nothing (e.g. only duplicates), return without snapshot or save</li>
 *   <li>commit under the write lock: one pre-write snapshot, apply all changes to the live client,
 *       one atomic save (mtime/SHA guard); any failure restores the client from the snapshot or
 *       poisons the portfolio. A commit that turns out to change nothing (no new quotes) or that failed
 *       without replacing the file drops its snapshot again</li>
 *   <li>invalidate caches and write one audit entry for the whole changeset</li>
 *   <li>unlocked again: have the quotes of new securities loaded in the background</li>
 * </ol>
 */
public class MutationExecutor {

    private static final Pattern REF_PATTERN = Pattern.compile("^\\$[A-Za-z0-9_.-]{1,64}$");

    /** @param prepared result of {@link Operation#preparation}, set by the executor */
    public record PlannedChange(Operation<?> op, String ref, Object input, Object prepared) {
        public PlannedChange(Operation<?> op, String ref, Object input) {
            this(op, ref, input, null);
        }
    }

    private record Run(List<ChangeResult> results, List<OpOutcome> outcomes, List<WriteWarning> warnings,
                       List<String> newFeeds) {
        boolean changed() {
            return outcomes.stream().anyMatch(OpOutcome::changed);
        }
    }

    private final FolioConfig config;
    private final PortfolioRegistry registry;
    private final PortfolioClientAdapter readAdapter;
    private final PersistenceService persistence;
    private final CalculationService calculations;
    private final AuditLogService auditLog;
    private final OperationCatalog catalog;
    private final ObjectMapper strict = JsonInputs.operationInputMapper();
    private volatile BiConsumer<String, List<String>> quoteLoader = (fileId, securityUuids) -> { };

    public MutationExecutor(FolioConfig config, PortfolioRegistry registry, PortfolioClientAdapter readAdapter,
                            PersistenceService persistence, CalculationService calculations,
                            AuditLogService auditLog, OperationCatalog catalog) {
        this.config = config;
        this.registry = registry;
        this.readAdapter = readAdapter;
        this.persistence = persistence;
        this.calculations = calculations;
        this.auditLog = auditLog;
        this.catalog = catalog;
    }

    /** Where to load quotes of securities a committed changeset gave a feed; called without any lock held. */
    public void setQuoteLoader(BiConsumer<String, List<String>> quoteLoader) {
        this.quoteLoader = quoteLoader;
    }

    public OperationCatalog catalog() {
        return catalog;
    }

    public List<OperationInfo> describe() {
        return catalog.all().stream()
            .map(op -> new OperationInfo(op.name(), op.description(), JsonSchemas.of(op.inputType())))
            .toList();
    }

    /** Applies a changeset as sent by REST or MCP. {@code queryDryRun=true} always wins over the body. */
    public ChangesetResponse applyChangeset(String fileId, ChangesetRequest req, Boolean queryDryRun,
                                            String defaultSource) throws IOException {
        if (req == null || req.changes() == null || req.changes().isEmpty()) {
            throw new ValidationException("Changeset must include a non-empty 'changes' list.");
        }
        List<PlannedChange> planned = new ArrayList<>(req.changes().size());
        List<String> refs = new ArrayList<>();
        for (int i = 0; i < req.changes().size(); i++) {
            ChangeRequest c = req.changes().get(i);
            if (c == null || c.op() == null || c.op().isBlank()) {
                throw new ValidationException("changes[" + i + "]: 'op' is required.");
            }
            Operation<?> op = catalog.find(c.op());
            if (op == null) {
                throw new ValidationException("changes[" + i + "]: unknown operation '" + c.op()
                    + "'. Known: " + String.join(", ", catalog.all().stream().map(Operation::name).toList()));
            }
            String ref = c.ref() == null || c.ref().isBlank() ? null : c.ref().trim();
            if (ref != null) {
                if (!REF_PATTERN.matcher(ref).matches()) {
                    throw new ValidationException("changes[" + i + "]: 'ref' must look like '$name' "
                        + "(letters, digits, '_', '-', '.').");
                }
                if (refs.contains(ref)) {
                    throw new ValidationException("changes[" + i + "]: ref '" + ref + "' is already defined.");
                }
                refs.add(ref);
            }
            planned.add(new PlannedChange(op, ref, c.input() == null ? strict.createObjectNode() : c.input()));
        }
        boolean dryRun = Boolean.TRUE.equals(queryDryRun) || Boolean.TRUE.equals(req.dryRun());
        String source = req.source() == null || req.source().isBlank() ? defaultSource : req.source().trim();
        return execute(fileId, planned, dryRun, source);
    }

    /** Runs one typed operation, e.g. for a resource-style REST route. */
    public <I> ChangesetResponse executeOne(String fileId, Operation<I> op, I input, boolean dryRun, String source)
            throws IOException {
        return execute(fileId, List.of(new PlannedChange(op, null, input)), dryRun, source);
    }

    /** Dry run of one typed operation that streams its progress events (see {@link OpContext#report}). */
    public <I> ChangesetResponse previewOne(String fileId, Operation<I> op, I input, String source,
                                            Consumer<Object> progress) throws IOException {
        String src = source == null || source.isBlank() ? null : source.trim();
        List<PlannedChange> changes = prepare(fileId, List.of(new PlannedChange(op, null, input)));
        try {
            return registry.readLocked(fileId, managed -> {
                Run preview = run(loadWorkingCopyUnchecked(managed), changes, true, src, progress);
                return response(fileId, true, managed.revision(), null, preview);
            });
        } catch (UncheckedIOException e) {
            throw e.getCause();
        }
    }

    public ChangesetResponse execute(String fileId, List<PlannedChange> planned, boolean dryRun, String source)
            throws IOException {
        String src = source == null || source.isBlank() ? null : source.trim();
        if (!dryRun) requireWritable();
        List<PlannedChange> changes = prepare(fileId, planned);
        if (dryRun) {
            try {
                return registry.readLocked(fileId, managed -> {
                    Run preview = run(loadWorkingCopyUnchecked(managed), changes, true, src);
                    return response(fileId, true, managed.revision(), null, preview);
                });
            } catch (UncheckedIOException e) {
                throw e.getCause();
            }
        }

        List<String> newFeeds = new ArrayList<>();
        ChangesetResponse response = registry.writeLocked(fileId, managed -> {
            Run preview = run(loadWorkingCopy(managed), changes, true, src);
            if (!preview.changed()) {
                return response(fileId, false, managed.revision(), null, preview);
            }

            Instant prevMtime = managed.loadedMtime();
            String prevSha = managed.loadedSha256();
            String backupId = persistence.createPreWriteSnapshot(managed);
            Set<String> violationsBefore = Invariants.ENABLED ? Invariants.check(managed.client()) : Set.of();
            Run committed;
            try {
                committed = run(managed.client(), changes, false, src);
                if (!committed.changed()) {
                    // Only operations whose preview cannot know the outcome (quote downloads) get here; an
                    // operation that reports no change has not touched the Client, so nothing is saved.
                    persistence.discardSnapshotIfUnchanged(managed, backupId);
                    return response(fileId, false, managed.revision(), null, committed);
                }
                if (Invariants.ENABLED) requireInvariants(violationsBefore, managed.client());
                persistence.saveAtomically(managed, false);
            } catch (IOException | RuntimeException e) {
                rollbackFromSnapshotOrPoison(managed, backupId, prevMtime, prevSha, e);
                throw e;
            }

            calculations.invalidateAll();
            audit(fileId, changes, committed, backupId, src);
            newFeeds.addAll(committed.newFeeds());
            return response(fileId, false, managed.revision(), backupId, committed);
        });
        if (!newFeeds.isEmpty()) quoteLoader.accept(fileId, newFeeds);
        return response;
    }

    private List<PlannedChange> prepare(String fileId, List<PlannedChange> changes) {
        if (changes.stream().allMatch(c -> c.op().preparation() == null)) return changes;
        registry.require(fileId);
        List<PlannedChange> out = new ArrayList<>(changes.size());
        for (int i = 0; i < changes.size(); i++) {
            PlannedChange c = changes.get(i);
            out.add(new PlannedChange(c.op(), c.ref(), c.input(), prepare(c, prefix(changes, i))));
        }
        return out;
    }

    @SuppressWarnings({"unchecked", "rawtypes"})
    private Object prepare(PlannedChange change, String prefix) {
        Function<Object, Object> preparation = ((Operation) change.op()).preparation();
        return preparation == null ? null
            : coded(prefix, () -> preparation.apply(bind(change, Map.of(), Set.of(), prefix)));
    }

    private static String prefix(List<PlannedChange> changes, int i) {
        return changes.size() > 1 ? "changes[" + i + "] (" + changes.get(i).op().name() + "): " : "";
    }

    /** Dev/test guard: a write must not leave orphans or broken cross entries behind (rolled back otherwise). */
    private static void requireInvariants(Set<String> before, Client client) {
        List<String> broken = Invariants.introduced(before, client);
        if (!broken.isEmpty()) {
            throw new IllegalStateException("Write broke model invariants: " + String.join("; ", broken));
        }
    }

    public void requireWritable() {
        if (config.readOnly()) {
            throw new ReadOnlyException(ErrorCode.READ_ONLY, java.util.Map.of(), "Folio is running in read-only mode (FOLIO_READ_ONLY=true).");
        }
    }

    private Run run(Client client, List<PlannedChange> changes, boolean preview, String source) {
        return run(client, changes, preview, source, event -> {});
    }

    private Run run(Client client, List<PlannedChange> changes, boolean preview, String source,
                    Consumer<Object> progress) {
        OpContext ctx = new OpContext(preview, source, new ArrayList<>(), progress);
        Set<String> negativeBefore = new HashSet<>();
        for (WriteWarning warning : ConsistencyChecks.negativeShares(client)) negativeBefore.add(warning.message());
        Map<String, String> refs = new HashMap<>();
        Set<String> declaredRefs = new HashSet<>();
        for (PlannedChange c : changes) {
            if (c.ref() != null) declaredRefs.add(c.ref());
        }
        List<ChangeResult> results = new ArrayList<>(changes.size());
        List<OpOutcome> outcomes = new ArrayList<>(changes.size());
        for (int i = 0; i < changes.size(); i++) {
            PlannedChange change = changes.get(i);
            String prefix = prefix(changes, i);
            OpOutcome out = invoke(change.op(), client, bind(change, refs, declaredRefs, prefix),
                ctx.withPrepared(change.prepared()), prefix);
            if (change.ref() != null) {
                if (out.uuid() == null) {
                    throw new ValidationException(prefix + "this operation yields no UUID to bind to ref '"
                        + change.ref() + "'.");
                }
                refs.put(change.ref(), out.uuid());
            }
            outcomes.add(out);
            results.add(new ChangeResult(i, change.op().name(), change.ref(), out.uuid(), out.changed(), out.result()));
        }
        // Booked like PP desktop, which only reports a negative position afterwards (consistency check).
        for (WriteWarning finding : ConsistencyChecks.negativeShares(client)) {
            if (!negativeBefore.contains(finding.message())) ctx.warn(finding);
        }
        return new Run(results, outcomes, ctx.warnings(), ctx.newFeeds());
    }

    private Object bind(PlannedChange change, Map<String, String> refs, Set<String> declaredRefs, String prefix) {
        Class<?> type = change.op().inputType();
        if (!(change.input() instanceof JsonNode node)) {
            if (!type.isInstance(change.input())) {
                throw new IllegalStateException("Input of " + change.op().name() + " must be " + type.getSimpleName());
            }
            return change.input();
        }
        if (!node.isObject()) {
            throw new ValidationException(prefix + "'input' must be a JSON object.");
        }
        JsonNode resolved = refs.isEmpty() ? node : substituteRefs(node.deepCopy(), refs);
        String early = firstUnboundRef(resolved, declaredRefs);
        if (early != null) {
            throw new ValidationException(prefix + "ref '" + early + "' is used before the change that defines it.");
        }
        try {
            return strict.treeToValue(resolved, type);
        } catch (JsonProcessingException e) {
            throw new ValidationException(ErrorCode.INVALID_INPUT, Map.of(),
                prefix + "invalid input: " + JsonInputErrors.describe(e));
        }
    }

    /** A string value naming a ref that a later change of the changeset defines (still unbound here). */
    private static String firstUnboundRef(JsonNode node, Set<String> declaredRefs) {
        if (declaredRefs.isEmpty()) return null;
        if (node.isTextual()) return declaredRefs.contains(node.asText()) ? node.asText() : null;
        Iterator<Map.Entry<String, JsonNode>> fields = node.fields();
        while (fields.hasNext()) {
            Map.Entry<String, JsonNode> f = fields.next();
            if (declaredRefs.contains(f.getKey())) return f.getKey();
            String found = firstUnboundRef(f.getValue(), declaredRefs);
            if (found != null) return found;
        }
        for (JsonNode child : node.isArray() ? node : List.<JsonNode>of()) {
            String found = firstUnboundRef(child, declaredRefs);
            if (found != null) return found;
        }
        return null;
    }

    /** Replaces every string value that equals a bound ref (e.g. "$cash") with its UUID. */
    private static JsonNode substituteRefs(JsonNode node, Map<String, String> refs) {
        if (node instanceof ObjectNode obj) {
            // Keys are substituted too, for map inputs keyed by id (e.g. attributes.set values).
            ObjectNode out = obj.objectNode();
            Iterator<Map.Entry<String, JsonNode>> fields = obj.fields();
            while (fields.hasNext()) {
                Map.Entry<String, JsonNode> f = fields.next();
                out.set(refs.getOrDefault(f.getKey(), f.getKey()), substituteRefs(f.getValue(), refs));
            }
            return out;
        }
        if (node instanceof ArrayNode arr) {
            for (int i = 0; i < arr.size(); i++) {
                arr.set(i, substituteRefs(arr.get(i), refs));
            }
            return arr;
        }
        if (node.isTextual() && refs.containsKey(node.asText())) {
            return TextNode.valueOf(refs.get(node.asText()));
        }
        return node;
    }

    @SuppressWarnings({"unchecked", "rawtypes"})
    private static OpOutcome invoke(Operation op, Client client, Object input, OpContext ctx, String prefix) {
        return coded(prefix, () -> op.apply(client, input, ctx));
    }

    /** Core exceptions as service exceptions, naming the change they belong to. */
    private static <T> T coded(String prefix, Supplier<T> step) {
        try {
            return step.get();
        } catch (CoreValidationException | IllegalArgumentException e) {
            throw new ValidationException(CodedException.codeOf(e), CodedException.paramsOf(e), prefix + e.getMessage());
        } catch (CoreDuplicateException e) {
            throw new DuplicateConflictException(e.code(), e.params(), prefix + e.getMessage());
        } catch (CoreNotFoundException e) {
            throw new PortfolioNotFoundException(e.code(), e.params(), prefix + e.getMessage());
        }
    }

    /**
     * Loads an independent Client from the exact bytes Folio last loaded or saved. The SHA-256 check makes
     * sure the preview never runs against an external edit the watcher has not reloaded yet.
     */
    private Client loadWorkingCopy(ManagedPortfolio managed) throws IOException {
        byte[] bytes;
        try {
            bytes = Files.readAllBytes(managed.path());
        } catch (NoSuchFileException e) {
            throw new OptimisticLockConflictException(ErrorCode.FILE_MISSING, java.util.Map.of("file", managed.fileId()),
                "Portfolio file '" + managed.fileId()
                + "' no longer exists on disk (externally deleted or renamed). Refusing to write.");
        }
        if (!PersistenceService.sha256(bytes).equals(managed.loadedSha256())) {
            throw PersistenceService.externalChange(managed,
                "(disk content differs from loaded state); retry after it has been reloaded.");
        }
        if (managed.password() == null || managed.password().length == 0) {
            Client loaded = readAdapter.tryLoadCompressedBinary(bytes);
            if (loaded != null) {
                return loaded;
            }
        }
        Path dir = Files.createTempDirectory("folio-changeset-");
        Path copy = dir.resolve(managed.path().getFileName());
        try {
            Files.write(copy, bytes);
            return readAdapter.load(copy, managed.password());
        } finally {
            Files.deleteIfExists(copy);
            Files.deleteIfExists(dir);
        }
    }

    private Client loadWorkingCopyUnchecked(ManagedPortfolio managed) {
        try {
            return loadWorkingCopy(managed);
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    /**
     * Restores the live Client from the immutable pre-write snapshot with the exact prior (mtime, sha256),
     * never touching the live file. If that fails too, poisons the portfolio (HTTP 503) so a half-applied
     * changeset is never served.
     */
    private void rollbackFromSnapshotOrPoison(ManagedPortfolio managed, String backupId,
                                              Instant prevMtime, String prevSha, Exception cause) {
        try {
            Path snapshotFile = PersistenceService.snapshotDirFor(
                managed.path().getParent(), managed.fileId()).resolve(backupId);
            Client clean = readAdapter.load(snapshotFile, managed.password());
            managed.rollbackState(clean, prevMtime, prevSha);
            // A write that never replaced the file leaves no restore point behind.
            persistence.discardSnapshotIfUnchanged(managed, backupId);
        } catch (Exception rollbackErr) {
            managed.poison("Write failed (" + cause.getMessage() + ") and snapshot rollback failed ("
                + rollbackErr.getMessage() + ").");
        }
    }

    private void audit(String fileId, List<PlannedChange> changes, Run run, String backupId, String source) {
        List<String> ops = changes.stream().map(c -> c.op().name()).toList();
        List<String> uuids = run.outcomes().stream().flatMap(o -> o.affected().stream()).toList();
        String action;
        String summary;
        if (changes.size() == 1) {
            action = changes.get(0).op().auditAction();
            summary = run.outcomes().get(0).summary();
        } else {
            action = "CHANGESET_APPLIED";
            List<String> parts = run.outcomes().stream().filter(OpOutcome::changed).map(OpOutcome::summary).toList();
            summary = parts.size() + " changes: " + String.join("; ", parts);
        }
        List<AuditLogService.ChangeDetail> details = new ArrayList<>();
        for (int i = 0; i < changes.size(); i++) {
            OpOutcome o = run.outcomes().get(i);
            if (!o.changed()) continue;
            details.add(new AuditLogService.ChangeDetail(changes.get(i).op().name(), o.target(), o.fields(),
                o.count(), o.summary(), o.values(), null));
        }
        auditLog.append(fileId, action, summary, backupId, uuids, source, ops, details);
    }

    private static ChangesetResponse response(String fileId, boolean dryRun, long revision, String backupId, Run run) {
        return new ChangesetResponse(fileId, dryRun, revision, backupId, run.changed(), run.results(), run.warnings());
    }
}
