package dev.folio.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.SerializationFeature;
import com.fasterxml.jackson.datatype.jsr310.JavaTimeModule;
import dev.folio.core.model.Nullable;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * Append-only JSONL audit log per portfolio file stored in {@code <dataDir>/audit/<fileId>.jsonl}.
 */
public class AuditLogService {

    private static final Logger log = LoggerFactory.getLogger(AuditLogService.class);

    public record AuditEntry(
        Instant timestamp,
        String action,
        String summary,
        @Nullable String backupId,
        List<String> transactionUuids,
        @Nullable String source,
        List<String> operations,
        List<ChangeDetail> changes
    ) {}

    /**
     * One applied operation of an audit entry (a changeset holds several).
     *
     * @param op      catalog operation, e.g. {@code instrument.update}
     * @param target  display name of the touched entity (null when unknown)
     * @param fields  input fields whose value changed (update operations)
     * @param count   items touched (prices, transactions, ...), null when not countable
     * @param summary English one-liner, as in the entry's summary
     * @param values  old and new value per changed field, where the operation records them
     * @param diff    line diff for text documents (accounting rules), see {@link dev.folio.core.TextDiff}
     */
    public record ChangeDetail(String op, @Nullable String target, List<String> fields, Integer count, String summary,
                               List<dev.folio.core.ops.FieldChange> values, @Nullable String diff) {
        public ChangeDetail {
            fields = fields == null ? List.of() : List.copyOf(fields);
            values = values == null ? List.of() : List.copyOf(values);
        }

        public ChangeDetail(String op, @Nullable String target, List<String> fields, Integer count, String summary) {
            this(op, target, fields, count, summary, List.of(), null);
        }
    }

    /** One page of entries, newest first; {@code totalCount} counts every entry of the log. */
    public record AuditLogResponse(
        String fileId,
        List<AuditEntry> entries,
        int offset,
        int totalCount
    ) {}

    private final Path dataDir;
    private final ObjectMapper mapper;

    public AuditLogService(Path dataDir) {
        this.dataDir = dataDir.toAbsolutePath().normalize();
        this.mapper = new ObjectMapper()
            .registerModule(new JavaTimeModule())
            .disable(SerializationFeature.WRITE_DATES_AS_TIMESTAMPS);
    }

    public void append(String fileId, String action, String summary,
                       String backupId, List<String> transactionUuids, String source) {
        append(fileId, action, summary, backupId, transactionUuids, source, List.of());
    }

    /** @param operations catalog operations a changeset applied (empty for non-changeset actions) */
    public void append(String fileId, String action, String summary, String backupId,
                       List<String> transactionUuids, String source, List<String> operations) {
        append(fileId, action, summary, backupId, transactionUuids, source, operations, List.of());
    }

    /** @param changes the changed operations, one detail each, in changeset order */
    public synchronized void append(String fileId, String action, String summary, String backupId,
                                    List<String> transactionUuids, String source, List<String> operations,
                                    List<ChangeDetail> changes) {
        try {
            Path logFile = FileSidecars.auditLogFile(dataDir, fileId);
            Files.createDirectories(logFile.getParent());

            AuditEntry entry = new AuditEntry(
                Instant.now(),
                action,
                summary,
                backupId,
                transactionUuids != null ? List.copyOf(transactionUuids) : List.of(),
                (source == null || source.isBlank()) ? "api" : source.trim(),
                operations != null ? List.copyOf(operations) : List.of(),
                changes != null ? List.copyOf(changes) : List.of()
            );
            String line = mapper.writeValueAsString(entry) + "\n";
            Files.writeString(logFile, line, StandardCharsets.UTF_8,
                StandardOpenOption.CREATE, StandardOpenOption.APPEND);
        } catch (IOException e) {
            log.warn("Failed to append audit entry for '{}': {}", fileId, e.getMessage());
        }
    }

    public AuditLogResponse list(String fileId, int limit) throws IOException {
        return list(fileId, limit, 0);
    }

    public AuditLogResponse list(String fileId, int limit, int offset) throws IOException {
        int safeLimit = Math.max(1, Math.min(limit, 500));
        int safeOffset = Math.max(0, offset);
        List<AuditEntry> all = readNewestFirst(fileId);
        int from = Math.min(safeOffset, all.size());
        int to = Math.min(from + safeLimit, all.size());
        return new AuditLogResponse(fileId, List.copyOf(all.subList(from, to)), from, all.size());
    }

    /** The entry that names {@code backupId} (the write that took that pre-write snapshot), by backup id. */
    public java.util.Map<String, AuditEntry> entriesByBackupId(String fileId) throws IOException {
        java.util.Map<String, AuditEntry> byBackup = new java.util.HashMap<>();
        for (AuditEntry e : readNewestFirst(fileId)) {
            if (e.backupId() != null) byBackup.putIfAbsent(e.backupId(), e);
        }
        return byBackup;
    }

    /** Counts the stored audit entries for {@code fileId} without deserializing them. */
    public int count(String fileId) throws IOException {
        Path logFile = FileSidecars.auditLogFile(dataDir, fileId);
        if (!Files.isRegularFile(logFile)) return 0;
        int count = 0;
        for (String line : Files.readAllLines(logFile, StandardCharsets.UTF_8)) {
            if (!line.trim().isEmpty()) count++;
        }
        return count;
    }

    private List<AuditEntry> readNewestFirst(String fileId) throws IOException {
        Path logFile = FileSidecars.auditLogFile(dataDir, fileId);
        if (!Files.isRegularFile(logFile)) return List.of();
        List<String> lines = Files.readAllLines(logFile, StandardCharsets.UTF_8);
        List<AuditEntry> entries = new ArrayList<>(lines.size());
        for (int i = lines.size() - 1; i >= 0; i--) {
            String line = lines.get(i).trim();
            if (line.isEmpty()) continue;
            try {
                entries.add(withLegacyChanges(mapper.readValue(line, AuditEntry.class)));
            } catch (Exception e) {
                log.warn("Skipping malformed audit line in {}: {}", logFile.getFileName(), e.getMessage());
            }
        }
        return entries;
    }

    private static final java.util.regex.Pattern LEGACY_CHANGESET = java.util.regex.Pattern.compile("^\\d+ changes: (.*)$");
    private static final java.util.regex.Pattern QUOTED = java.util.regex.Pattern.compile("'(.*?)'(?=\\s\\(|$|,|\\s(?:in|from)\\s)");
    private static final java.util.regex.Pattern MARKED = java.util.regex.Pattern.compile("^Marked (?:in)?active: (.+) \\(");
    /** Actions logged without operation names by older versions, mapped to the operation they stand for. */
    private static final java.util.Map<String, String> LEGACY_ACTIONS = java.util.Map.of(
        "ACCOUNTING_RULES_UPDATED", "rules.save",
        "ACCOUNT_UPDATED", "account.update",
        "PDF_IMPORTED", "import.pdf",
        "CSV_IMPORTED", "import.csv",
        "TAXONOMY_ASSIGNED", "instrument.classify",
        "BACKUP_RESTORED", "backup.restore",
        "FILE_CREATED", "file.create",
        "FILE_IMPORTED", "file.import",
        "FILE_DELETED", "file.delete");
    private static final java.util.regex.Pattern PRICE_COUNT = java.util.regex.Pattern.compile("(\\d+) price\\(s\\)");

    /**
     * Entries written before {@code changes} existed only carry the operation names and the joined summary
     * ("3 changes: a; b; c"). When parts and operations line up, rebuild one detail per operation so the
     * activity log can show them; the target is the quoted name the summaries carry.
     */
    static AuditEntry withLegacyChanges(AuditEntry e) {
        if (e.changes() != null && !e.changes().isEmpty()) return e;
        List<String> ops = e.operations() == null ? List.of() : e.operations();
        List<ChangeDetail> changes = List.of();
        String legacyOp = ops.isEmpty() ? LEGACY_ACTIONS.get(e.action()) : null;
        if (legacyOp != null && e.summary() != null) {
            java.util.regex.Matcher q = QUOTED.matcher(e.summary());
            java.util.regex.Matcher marked = MARKED.matcher(e.summary());
            String target = marked.find() ? marked.group(1) : q.find() && !"rules.save".equals(legacyOp) ? q.group(1) : null;
            changes = List.of(new ChangeDetail(legacyOp, target,
                marked.find(0) ? List.of("retired") : List.of(), null, e.summary()));
        } else if (!ops.isEmpty() && e.summary() != null) {
            java.util.regex.Matcher m = LEGACY_CHANGESET.matcher(e.summary());
            List<String> parts = m.matches() ? List.of(m.group(1).split("; ")) : List.of(e.summary());
            if (parts.size() == ops.size()) {
                List<ChangeDetail> rebuilt = new ArrayList<>(parts.size());
                for (int i = 0; i < parts.size(); i++) {
                    java.util.regex.Matcher q = QUOTED.matcher(parts.get(i));
                    java.util.regex.Matcher n = PRICE_COUNT.matcher(parts.get(i));
                    rebuilt.add(new ChangeDetail(ops.get(i), q.find() ? q.group(1) : null, List.of(),
                        n.find() ? Integer.valueOf(n.group(1)) : null, parts.get(i)));
                }
                changes = rebuilt;
            }
        }
        return new AuditEntry(e.timestamp(), e.action(), e.summary(), e.backupId(),
            e.transactionUuids() == null ? List.of() : e.transactionUuids(), e.source(), ops, changes);
    }
}
