package dev.folio.service;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;
import java.util.stream.Stream;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * Moves Folio's own per-file state from a file's pre-#88 id to its current id at startup: the audit log,
 * pre-write snapshots, daily backups and per-file accounting rules. Idempotent: a source that is gone or a
 * target that already exists is left alone, so a second start changes nothing.
 */
public final class FileIdMigration {

    private static final Logger log = LoggerFactory.getLogger(FileIdMigration.class);
    private static final Pattern DAILY_SUFFIX = Pattern.compile("-\\d{4}-\\d{2}-\\d{2}\\.[A-Za-z]+$");

    private FileIdMigration() {}

    /** @param renamed new id -> old id */
    static void run(Path dataDir, Map<String, String> renamed) {
        if (renamed.isEmpty()) return;
        Map<Path, Path> moves = new LinkedHashMap<>();
        renamed.forEach((newId, oldId) -> {
            moves.put(dataDir.resolve("audit").resolve(oldId + ".jsonl"), dataDir.resolve("audit").resolve(newId + ".jsonl"));
            moves.put(PersistenceService.snapshotDirFor(dataDir, oldId), PersistenceService.snapshotDirFor(dataDir, newId));
            moves.put(dataDir.resolve(oldId + ".accounting.md"), dataDir.resolve(newId + ".accounting.md"));
            dailyBackups(dataDir.resolve(".backups"), oldId).forEach(f -> moves.put(f,
                f.resolveSibling(newId + f.getFileName().toString().substring(oldId.length()))));
        });
        // A target may be another file's old id that moves away in the same run: retry until nothing moves.
        boolean progress = true;
        while (progress && !moves.isEmpty()) {
            progress = false;
            for (var it = moves.entrySet().iterator(); it.hasNext(); ) {
                Map.Entry<Path, Path> m = it.next();
                if (!Files.exists(m.getKey())) {
                    it.remove();
                } else if (!Files.exists(m.getValue())) {
                    try {
                        Files.move(m.getKey(), m.getValue());
                        log.info("Moved {} to {} (file id changed, #88)", dataDir.relativize(m.getKey()),
                            dataDir.relativize(m.getValue()));
                    } catch (IOException e) {
                        log.warn("Could not move {} to {}: {}", m.getKey(), m.getValue(), e.getMessage());
                    }
                    it.remove();
                    progress = true;
                }
            }
        }
        moves.forEach((from, to) -> log.warn("Not moving {}: {} already exists", from, to));
    }

    private static List<Path> dailyBackups(Path dir, String oldId) {
        if (!Files.isDirectory(dir)) return List.of();
        try (Stream<Path> files = Files.list(dir)) {
            return new ArrayList<>(files.filter(f -> {
                String name = f.getFileName().toString();
                return name.startsWith(oldId) && DAILY_SUFFIX.matcher(name.substring(oldId.length())).matches();
            }).toList());
        } catch (IOException e) {
            log.warn("Could not list {}: {}", dir, e.getMessage());
            return List.of();
        }
    }
}
