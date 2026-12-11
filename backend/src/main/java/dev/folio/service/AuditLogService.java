package dev.folio.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.SerializationFeature;
import com.fasterxml.jackson.datatype.jsr310.JavaTimeModule;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collections;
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
        String backupId,
        List<String> transactionUuids,
        String source,
        List<String> operations
    ) {}

    public record AuditLogResponse(
        String fileId,
        List<AuditEntry> entries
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
    public synchronized void append(String fileId, String action, String summary, String backupId,
                                    List<String> transactionUuids, String source, List<String> operations) {
        try {
            Path auditDir = dataDir.resolve("audit");
            Files.createDirectories(auditDir);
            Path logFile = auditDir.resolve(fileId + ".jsonl");

            AuditEntry entry = new AuditEntry(
                Instant.now(),
                action,
                summary,
                backupId,
                transactionUuids != null ? List.copyOf(transactionUuids) : List.of(),
                (source == null || source.isBlank()) ? "api" : source.trim(),
                operations != null ? List.copyOf(operations) : List.of()
            );
            String line = mapper.writeValueAsString(entry) + "\n";
            Files.writeString(logFile, line, StandardCharsets.UTF_8,
                StandardOpenOption.CREATE, StandardOpenOption.APPEND);
        } catch (IOException e) {
            log.warn("Failed to append audit entry for '{}': {}", fileId, e.getMessage());
        }
    }

    public AuditLogResponse list(String fileId, int limit) throws IOException {
        int safeLimit = Math.max(1, Math.min(limit, 500));
        Path logFile = dataDir.resolve("audit").resolve(fileId + ".jsonl");
        if (!Files.isRegularFile(logFile)) {
            return new AuditLogResponse(fileId, List.of());
        }
        List<String> lines = Files.readAllLines(logFile, StandardCharsets.UTF_8);
        List<AuditEntry> entries = new ArrayList<>();
        for (int i = lines.size() - 1; i >= 0 && entries.size() < safeLimit; i--) {
            String line = lines.get(i).trim();
            if (line.isEmpty()) continue;
            try {
                entries.add(mapper.readValue(line, AuditEntry.class));
            } catch (Exception e) {
                log.warn("Skipping malformed audit line in {}: {}", logFile.getFileName(), e.getMessage());
            }
        }
        return new AuditLogResponse(fileId, Collections.unmodifiableList(entries));
    }
}
