package dev.folio.service;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.LinkedHashMap;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * Moves Folio's own per-file state from a file's pre-#88 id to its current id at startup: the audit log,
 * pre-write snapshots, daily backups, per-file accounting rules, dashboards and benchmarks (resolved centrally via {@link FileSidecars}).
 * Idempotent: a source that is gone or a target that already exists is left alone, so a second start changes nothing.
 */
public final class FileIdMigration {

    private static final Logger log = LoggerFactory.getLogger(FileIdMigration.class);

    private FileIdMigration() {}

    /** @param renamed new id -> old id */
    static void run(Path dataDir, Map<String, String> renamed) {
        if (renamed.isEmpty()) return;
        Map<Path, Path> moves = new LinkedHashMap<>();
        renamed.forEach((newId, oldId) -> moves.putAll(FileSidecars.renameMoves(dataDir, oldId, newId)));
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
}
