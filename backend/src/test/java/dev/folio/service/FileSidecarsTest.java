package dev.folio.service;

import static org.junit.jupiter.api.Assertions.*;

import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/** Unit tests for {@link FileSidecars}: path inventory, exact daily backup matching, and archive dir uniqueness. */
class FileSidecarsTest {

    @TempDir
    Path dataDir;

    @Test
    void dailyBackupsMatchExactSuffixWithoutPrefixCollisions() throws Exception {
        Path dailyDir = FileSidecars.dailyBackupDir(dataDir);
        Files.createDirectories(dailyDir);

        Path match1 = Files.writeString(dailyDir.resolve("test-2026-12-10.portfolio"), "a");
        Path match2 = Files.writeString(dailyDir.resolve("test-2026-12-11.xml"), "b");
        // Prefix collision traps: must NEVER match "test"
        Files.writeString(dailyDir.resolve("test-2-2026-12-10.portfolio"), "c");
        Files.writeString(dailyDir.resolve("test-depot-2026-12-10.portfolio"), "d");
        Files.writeString(dailyDir.resolve("testing-2026-12-10.portfolio"), "e");
        // Non-date suffixes: must NOT match
        Files.writeString(dailyDir.resolve("test-backup.portfolio"), "f");
        Files.writeString(dailyDir.resolve("test-2026-12-10"), "g");
        Files.writeString(dailyDir.resolve("test-2026-12-10.123"), "h");

        List<Path> found = FileSidecars.dailyBackups(dataDir, "test");
        assertEquals(List.of(match1, match2), found);
        assertEquals(2, FileSidecars.dailyBackupCount(dataDir, "test"));
        assertEquals(1, FileSidecars.dailyBackupCount(dataDir, "test-2"));
        assertEquals(0, FileSidecars.dailyBackupCount(dataDir, "missing"));
    }

    @Test
    void sidecarPathsAndRenameMovesCoverAllOnDiskSidecars() throws Exception {
        Path dailyDir = FileSidecars.dailyBackupDir(dataDir);
        Files.createDirectories(dailyDir);
        Path oldDaily = Files.writeString(dailyDir.resolve("old-2026-01-01.xml"), "x");

        assertEquals(dataDir.resolve("backups/old"), FileSidecars.snapshotDir(dataDir, "old"));
        assertEquals(PersistenceService.snapshotDirFor(dataDir, "old"), FileSidecars.snapshotDir(dataDir, "old"));
        assertEquals(dataDir.resolve("old.accounting.md"), FileSidecars.accountingRulesFile(dataDir, "old"));
        assertEquals(dataDir.resolve("audit/old.jsonl"), FileSidecars.auditLogFile(dataDir, "old"));

        Map<Path, Path> moves = FileSidecars.renameMoves(dataDir, "old", "new");
        assertEquals(dataDir.resolve("audit/new.jsonl"), moves.get(dataDir.resolve("audit/old.jsonl")));
        assertEquals(dataDir.resolve("backups/new"), moves.get(dataDir.resolve("backups/old")));
        assertEquals(dataDir.resolve("new.accounting.md"), moves.get(dataDir.resolve("old.accounting.md")));
        assertEquals(dataDir.resolve("dashboards/new.json"), moves.get(dataDir.resolve("dashboards/old.json")));
        assertEquals(dataDir.resolve("benchmarks/new.json"), moves.get(dataDir.resolve("benchmarks/old.json")));
        assertEquals(dataDir.resolve("live-quotes/files/new.json"), moves.get(dataDir.resolve("live-quotes/files/old.json")));
        assertEquals(dailyDir.resolve("new-2026-01-01.xml"), moves.get(oldDaily));
    }

    @Test
    void deletedArchiveDirIsUniqueWhenCalledInSameSecond() throws Exception {
        Instant fixed = Instant.parse("2026-12-15T22:30:00Z");
        Path first = FileSidecars.deletedArchiveDir(dataDir, "demo", fixed);
        assertEquals(dataDir.resolve("backups/_deleted/demo-20261215T223000Z"), first);
        Files.createDirectories(first);

        Path second = FileSidecars.deletedArchiveDir(dataDir, "demo", fixed);
        assertEquals(dataDir.resolve("backups/_deleted/demo-20261215T223000Z-2"), second);
    }

    @Test
    void tempFilesListBothSaveAndRestoreSiblingTemps() {
        Path portfolio = dataDir.resolve("My-Depot.portfolio");
        assertEquals(
            List.of(
                dataDir.resolve(".My-Depot.portfolio.folio.tmp"),
                dataDir.resolve(".My-Depot.portfolio.restore.tmp")
            ),
            FileSidecars.tempFiles(portfolio)
        );
    }
}
