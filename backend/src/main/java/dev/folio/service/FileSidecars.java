package dev.folio.service;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.LinkOption;
import java.nio.file.Path;
import java.time.Instant;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;
import java.util.stream.Stream;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * Single source of truth for every per-file sidecar and per-file shared-state entry tied to a
 * portfolio {@code fileId} in {@code FOLIO_DATA_DIR}.
 *
 * <p>Every service that reads, writes, migrates, archives, or deletes per-file state resolves its
 * paths here so new sidecars cannot drift between startup ID migration ({@link FileIdMigration})
 * and safe file deletion ({@link PersistenceService#deleteFile} / {@link WriteService#deleteFile}).
 */
public final class FileSidecars {

    private static final Logger log = LoggerFactory.getLogger(FileSidecars.class);

    /**
     * Inventory of every sidecar kind tied to a {@code fileId}. Any new per-file sidecar must be
     * added here and wired into {@link #renameMoves}, deletion/archiving, and tests.
     */
    public enum Kind {
        PRE_WRITE_SNAPSHOTS,
        DAILY_BACKUPS,
        ACCOUNTING_RULES,
        DASHBOARDS,
        BENCHMARKS,
        YAHOO_OFFER,
        AUDIT_LOG,
        QUOTE_REFRESH_FAILURES
    }

    /** Exact suffix of daily EoD backups: {@code -YYYY-MM-DD.<ext>} (prevents prefix collisions like {@code test} vs {@code test-2}). */
    static final Pattern DAILY_SUFFIX = Pattern.compile("-\\d{4}-\\d{2}-\\d{2}\\.[A-Za-z]+$");

    private static final DateTimeFormatter ARCHIVE_TS =
        DateTimeFormatter.ofPattern("yyyyMMdd'T'HHmmss'Z'").withZone(ZoneOffset.UTC);

    private FileSidecars() {}

    /** Directory holding pre-write snapshots for {@code fileId}: {@code <dataDir>/backups/<fileId>/}. */
    public static Path snapshotDir(Path dataDir, String fileId) {
        return dataDir.resolve("backups").resolve(fileId);
    }

    /** Root directory for archived backups of deleted files: {@code <dataDir>/backups/_deleted/}. */
    public static Path deletedArchiveRoot(Path dataDir) {
        return dataDir.resolve("backups").resolve("_deleted");
    }

    /**
     * Unique archive directory for a deleted file's retained sidecars:
     * {@code <dataDir>/backups/_deleted/<fileId>-<yyyyMMddTHHmmssZ>/} (with {@code -2}, {@code -3}
     * if deleted more than once within the same UTC second).
     */
    public static Path deletedArchiveDir(Path dataDir, String fileId, Instant now) {
        Path root = deletedArchiveRoot(dataDir);
        String base = fileId + "-" + ARCHIVE_TS.format(now);
        Path candidate = root.resolve(base);
        int suffix = 2;
        while (Files.exists(candidate)) {
            candidate = root.resolve(base + "-" + suffix++);
        }
        return candidate;
    }

    /** Shared directory holding daily EoD backups: {@code <dataDir>/.backups/}. */
    public static Path dailyBackupDir(Path dataDir) {
        return dataDir.resolve(".backups");
    }

    /** Per-file accounting rules file: {@code <dataDir>/<fileId>.accounting.md}. */
    public static Path accountingRulesFile(Path dataDir, String fileId) {
        return dataDir.resolve(fileId + ".accounting.md");
    }

    /** The file's own dashboards: {@code <dataDir>/dashboards/<fileId>.json}. */
    public static Path dashboardsFile(Path dataDir, String fileId) {
        return dataDir.resolve("dashboards").resolve(fileId + ".json");
    }

    /** The securities the performance chart is compared with: {@code <dataDir>/benchmarks/<fileId>.json}. */
    public static Path benchmarksFile(Path dataDir, String fileId) {
        return dataDir.resolve("benchmarks").resolve(fileId + ".json");
    }

    /** Whether the offer to take live quotes from Yahoo was answered: {@code <dataDir>/live-quotes/files/<fileId>.json}. */
    public static Path yahooOfferFile(Path dataDir, String fileId) {
        return dataDir.resolve("live-quotes").resolve("files").resolve(fileId + ".json");
    }

    /** Per-file append-only audit log: {@code <dataDir>/audit/<fileId>.jsonl}. */
    public static Path auditLogFile(Path dataDir, String fileId) {
        return dataDir.resolve("audit").resolve(fileId + ".jsonl");
    }

    /** Sibling temporary files created by {@link PersistenceService} during saves and restores. */
    public static List<Path> tempFiles(Path portfolioPath) {
        String name = portfolioPath.getFileName().toString();
        return List.of(
            portfolioPath.resolveSibling("." + name + ".folio.tmp"),
            portfolioPath.resolveSibling("." + name + ".restore.tmp")
        );
    }

    /**
     * Regular files in {@code <dataDir>/.backups/} belonging to {@code fileId}, matched strictly via
     * {@link #DAILY_SUFFIX} so {@code test} never matches {@code test-2-2026-01-01.portfolio}.
     */
    public static List<Path> dailyBackups(Path dataDir, String fileId) {
        Path dir = dailyBackupDir(dataDir);
        if (!Files.isDirectory(dir)) {
            return List.of();
        }
        try (Stream<Path> files = Files.list(dir)) {
            return new ArrayList<>(files
                .filter(f -> Files.isRegularFile(f, LinkOption.NOFOLLOW_LINKS))
                .filter(f -> isDailyBackupOf(f.getFileName().toString(), fileId))
                .sorted()
                .toList());
        } catch (IOException e) {
            log.warn("Could not list {}: {}", dir, e.getMessage());
            return List.of();
        }
    }

    /** Returns true iff {@code fileName} is a daily EoD backup matching {@code <fileId>-YYYY-MM-DD.<ext>}. */
    public static boolean isDailyBackupOf(String fileName, String fileId) {
        if (fileName == null || fileId == null || !fileName.startsWith(fileId)) {
            return false;
        }
        return DAILY_SUFFIX.matcher(fileName.substring(fileId.length())).matches();
    }

    /** Number of daily EoD backups currently stored for {@code fileId}. */
    public static int dailyBackupCount(Path dataDir, String fileId) {
        return dailyBackups(dataDir, fileId).size();
    }

    /** Whether {@code fileId} has its own per-file accounting rules ({@code <fileId>.accounting.md}). */
    public static boolean hasCustomAccountingRules(Path dataDir, String fileId) {
        return Files.isRegularFile(accountingRulesFile(dataDir, fileId), LinkOption.NOFOLLOW_LINKS);
    }

    /**
     * Filesystem moves required when migrating all on-disk sidecars of a portfolio from {@code oldId}
     * to {@code newId} (used by {@link FileIdMigration}).
     */
    static Map<Path, Path> renameMoves(Path dataDir, String oldId, String newId) {
        Map<Path, Path> moves = new LinkedHashMap<>();
        moves.put(auditLogFile(dataDir, oldId), auditLogFile(dataDir, newId));
        moves.put(snapshotDir(dataDir, oldId), snapshotDir(dataDir, newId));
        moves.put(accountingRulesFile(dataDir, oldId), accountingRulesFile(dataDir, newId));
        moves.put(dashboardsFile(dataDir, oldId), dashboardsFile(dataDir, newId));
        moves.put(benchmarksFile(dataDir, oldId), benchmarksFile(dataDir, newId));
        moves.put(yahooOfferFile(dataDir, oldId), yahooOfferFile(dataDir, newId));
        for (Path f : dailyBackups(dataDir, oldId)) {
            String suffix = f.getFileName().toString().substring(oldId.length());
            moves.put(f, f.resolveSibling(newId + suffix));
        }
        return moves;
    }

    /** Clears per-file entries in shared cross-file state stores (currently quote refresh failures). */
    public static void clearSharedState(String fileId, QuoteSourceService quoteSources) {
        if (quoteSources != null) {
            quoteSources.clearFile(fileId);
        }
    }
}
