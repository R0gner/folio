package dev.folio.service;

import dev.folio.core.ErrorCode;
import dev.folio.core.PortfolioClientAdapter;
import dev.folio.service.ServiceExceptions.InvalidQueryException;
import dev.folio.service.ServiceExceptions.OptimisticLockConflictException;
import dev.folio.service.ServiceExceptions.PortfolioNotFoundException;
import java.io.IOException;
import java.io.InputStream;
import java.nio.channels.FileChannel;
import java.nio.file.AtomicMoveNotSupportedException;
import java.nio.file.Files;
import java.nio.file.LinkOption;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.nio.file.StandardOpenOption;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.regex.Pattern;
import java.util.stream.Stream;
import name.abuchen.portfolio.model.Client;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * Atomic, conflict-guarded file persistence, daily EoD backups, and Pre-Write Snapshot Backups.
 * Enforces: optimistic mtime/SHA-256 guard -> sibling .tmp -> fsync -> hash/mtime from tmp
 * -> immediate re-check of optimistic guard -> atomic move -> fsync parent dir.
 */
public class PersistenceService {

    private static final Logger log = LoggerFactory.getLogger(PersistenceService.class);
    private static final DateTimeFormatter SNAPSHOT_TS =
        DateTimeFormatter.ofPattern("yyyyMMdd'T'HHmmssSSS'Z'").withZone(ZoneOffset.UTC);
    private static final Pattern SAFE_BACKUP_ID = Pattern.compile("^[A-Za-z0-9._-]+$");

    public record BackupInfo(
        String backupId,
        Instant createdAt,
        long sizeBytes,
        String sha256
    ) {}

    public record RestoreResult(
        String fileId,
        String restoredBackupId,
        String preRestoreBackupId,
        long revision
    ) {}

    public record DeleteFileResult(
        String fileId,
        String fileName,
        boolean deletedBackups,
        int deletedSnapshotsCount,
        int deletedDailyBackupsCount,
        int keptBackupsCount,
        String preDeleteSnapshotId,
        boolean deletedAccountingRules,
        boolean deletedAuditLog
    ) {}

    private final PortfolioClientAdapter adapter;
    private final boolean backupEnabled;
    private final int backupRetentionDays;
    private final SnapshotRetention snapshotRetention;
    // Snapshots are immutable once written, so their hash is computed once per (path, size, mtime).
    private final Map<SnapshotKey, String> snapshotShaCache = new ConcurrentHashMap<>();

    private record SnapshotKey(Path path, long size, Instant mtime) {}

    public PersistenceService(PortfolioClientAdapter adapter, boolean backupEnabled, int backupRetentionDays) {
        this(adapter, backupEnabled, backupRetentionDays, SnapshotRetention.defaults());
    }

    public PersistenceService(PortfolioClientAdapter adapter, boolean backupEnabled,
                              int backupRetentionDays, int writeBackupKeep) {
        this(adapter, backupEnabled, backupRetentionDays, SnapshotRetention.withKeepLast(writeBackupKeep));
    }

    public PersistenceService(PortfolioClientAdapter adapter, boolean backupEnabled,
                              int backupRetentionDays, SnapshotRetention snapshotRetention) {
        this.adapter = adapter;
        this.backupEnabled = backupEnabled;
        this.backupRetentionDays = Math.max(1, backupRetentionDays);
        this.snapshotRetention = snapshotRetention;
    }

    /**
     * Saves the managed portfolio atomically (used for EoD quote refreshes with optional daily backup).
     * Caller MUST hold {@code managed.lock().writeLock()}.
     */
    public void saveAtomically(ManagedPortfolio managed) throws IOException {
        saveAtomically(managed, true);
    }

    /**
     * Saves the managed portfolio atomically. Caller MUST hold {@code managed.lock().writeLock()}.
     * Computes new mtime + SHA-256 from {@code tmpFile} BEFORE atomic rename (Fix #1) and
     * re-checks the optimistic guard immediately before rename (Fix #3).
     */
    public void saveAtomically(ManagedPortfolio managed, boolean createDailyBackup) throws IOException {
        Path target = managed.path();
        verifyOptimisticGuard(managed);

        if (createDailyBackup && backupEnabled && Files.exists(target)) {
            writeDailyBackup(managed);
        }

        String fileName = target.getFileName().toString();
        Path tmpFile = target.resolveSibling("." + fileName + ".folio.tmp");
        try {
            String writtenSha = adapter.save(managed.client(), tmpFile, managed.password());
            fsyncFile(tmpFile);

            // Fix #1: Read mtime & SHA-256 from tmpFile BEFORE atomic rename (rename preserves both)
            Instant newMtime = Files.getLastModifiedTime(tmpFile).toInstant();
            String newSha = writtenSha != null ? writtenSha : computeSha256(tmpFile);

            // Fix #3: Re-verify optimistic guard immediately before atomic rename to close TOCTOU window
            verifyOptimisticGuard(managed);

            moveAtomically(tmpFile, target);
            fsyncDirectory(target.getParent());

            managed.markSaved(newMtime, newSha);
            log.info("Atomically saved portfolio '{}' (revision={})", managed.fileId(), managed.revision());
        } finally {
            Files.deleteIfExists(tmpFile);
        }
    }

    /**
     * Creates exactly one durable Pre-Write Snapshot Backup of the current on-disk file in
     * {@code <dataDir>/backups/<fileId>/} before a structural write.
     * Caller MUST hold {@code managed.lock().writeLock()}.
     */
    public String createPreWriteSnapshot(ManagedPortfolio managed) throws IOException {
        return createPreWriteSnapshot(managed, null);
    }

    public String createPreWriteSnapshot(ManagedPortfolio managed, String protectedBackupId) throws IOException {
        verifyOptimisticGuard(managed);
        return copyAndFsyncSnapshot(managed, managed.loadedSha256(), true, protectedBackupId);
    }

    private String copyAndFsyncSnapshot(ManagedPortfolio managed, String expectedSha,
                                        boolean prune, String protectedBackupId) throws IOException {
        Path target = managed.path();
        Path backupDir = snapshotDirFor(target.getParent(), managed.fileId());
        Files.createDirectories(backupDir);

        String name = target.getFileName().toString();
        int dot = name.lastIndexOf('.');
        String ext = dot >= 0 ? name.substring(dot) : ".portfolio";
        String shortRand = UUID.randomUUID().toString().substring(0, 8);
        String backupId = SNAPSHOT_TS.format(Instant.now()) + "-" + shortRand + ext;

        Path snapshotFile = backupDir.resolve(backupId);
        Files.copy(target, snapshotFile, StandardCopyOption.COPY_ATTRIBUTES);
        // An external save between the guard and the copy would make the snapshot differ from the expected state.
        if (!computeSha256(snapshotFile).equals(expectedSha)) {
            Files.deleteIfExists(snapshotFile);
            throw externalChange(managed, "while taking the pre-write snapshot. Refusing to overwrite.");
        }
        // Fix #5: Ensure snapshot file and backup directory are durable before returning
        fsyncFile(snapshotFile);
        fsyncDirectory(backupDir);

        if (prune) {
            pruneWriteSnapshots(backupDir, protectedBackupId);
        }
        log.info("Created pre-write snapshot '{}' for portfolio '{}'", backupId, managed.fileId());
        return backupId;
    }

    /**
     * Deletes a managed portfolio file safely under its write lock:
     * verifies the optimistic guard (allowing deletion of a known unreadable file whose on-disk SHA has
     * not changed again), optionally takes a final fsynced pre-delete snapshot and archives all retained
     * sidecars into {@code backups/_deleted/<fileId>-<ts>/}, unregisters the portfolio, unlinks the
     * primary file and sibling temp files, and (when {@code deleteBackups} is true) deletes all snapshots,
     * daily backups, per-file accounting rules, dashboards and benchmarks while keeping the audit log intact.
     * Caller MUST hold {@code managed.lock().writeLock()}.
     */
    public DeleteFileResult deleteFile(ManagedPortfolio managed, boolean deleteBackups,
                                       Runnable unregisterUnderWriteLock,
                                       AccountingRulesService accountingRules) throws IOException {
        Path target = managed.path();
        Path dataDir = target.getParent();
        String fileId = managed.fileId();
        String fileName = target.getFileName().toString();

        String expectedSha = verifyOptimisticGuardForDelete(managed);

        String preDeleteSnapshotId = null;
        int deletedSnapshotsCount = 0;
        int deletedDailyBackupsCount = 0;
        int keptBackupsCount = 0;
        boolean deletedAccountingRules = false;

        if (!deleteBackups) {
            preDeleteSnapshotId = copyAndFsyncSnapshot(managed, expectedSha, false, null);
            // Re-verify optimistic guard immediately before unlinking to close the TOCTOU window
            // after taking the pre-delete snapshot (matches saveAtomically / restoreBackup).
            verifyOptimisticGuardForDelete(managed);
        }

        unregisterUnderWriteLock.run();

        Files.deleteIfExists(target);
        for (Path tmp : FileSidecars.tempFiles(target)) {
            Files.deleteIfExists(tmp);
        }
        fsyncDirectory(dataDir);

        if (!deleteBackups) {
            keptBackupsCount = archiveSidecarsOnDelete(dataDir, fileId, accountingRules);
        } else {
            deletedSnapshotsCount = deleteSnapshotDirSafely(dataDir, fileId);
            List<Path> daily = FileSidecars.dailyBackups(dataDir, fileId);
            for (Path df : daily) {
                if (Files.deleteIfExists(df)) {
                    deletedDailyBackupsCount++;
                }
            }
            if (deletedDailyBackupsCount > 0) {
                fsyncDirectory(FileSidecars.dailyBackupDir(dataDir));
            }
            if (accountingRules != null) {
                deletedAccountingRules = accountingRules.deleteFileRules(fileId);
            }
            DashboardService.store(dataDir, fileId).delete();
            BenchmarkService.store(dataDir, fileId).delete();
            YahooOfferService.store(dataDir, fileId).delete();
        }

        return new DeleteFileResult(
            fileId,
            fileName,
            deleteBackups,
            deletedSnapshotsCount,
            deletedDailyBackupsCount,
            keptBackupsCount,
            preDeleteSnapshotId,
            deletedAccountingRules,
            false
        );
    }

    private String verifyOptimisticGuardForDelete(ManagedPortfolio managed) throws IOException {
        Path target = managed.path();
        if (!Files.exists(target)) {
            throw new OptimisticLockConflictException(ErrorCode.FILE_MISSING, Map.of("file", managed.fileId()),
                "Target portfolio file '" + managed.fileId()
                    + "' no longer exists on disk (externally deleted or renamed). Refusing to delete.");
        }
        if (managed.unreadableError() != null && managed.unreadableSha256() != null) {
            String diskSha = computeSha256(target);
            if (!diskSha.equals(managed.unreadableSha256())) {
                throw new OptimisticLockConflictException(ErrorCode.FILE_CHANGED, Map.of("file", managed.fileId()),
                    "External modification detected for '" + managed.fileId()
                        + "' after it became unreadable. Refusing to delete.");
            }
            return diskSha;
        }
        verifyOptimisticGuard(managed);
        return managed.loadedSha256();
    }

    private int archiveSidecarsOnDelete(Path dataDir, String fileId, AccountingRulesService accountingRules)
            throws IOException {
        Path snapshotDir = FileSidecars.snapshotDir(dataDir, fileId);
        List<Path> daily = FileSidecars.dailyBackups(dataDir, fileId);
        int keptSnapshots = countRegularFiles(snapshotDir);
        int keptDaily = daily.size();

        Path archiveDir = FileSidecars.deletedArchiveDir(dataDir, fileId, Instant.now());
        Path deletedRoot = archiveDir.getParent();
        Files.createDirectories(deletedRoot);

        if (Files.isDirectory(snapshotDir, LinkOption.NOFOLLOW_LINKS)) {
            Files.move(snapshotDir, archiveDir);
            evictSnapshotCacheUnder(snapshotDir);
        } else {
            Files.createDirectories(archiveDir);
        }

        if (!daily.isEmpty()) {
            Path dailyArchive = archiveDir.resolve("daily");
            Files.createDirectories(dailyArchive);
            for (Path df : daily) {
                Files.move(df, dailyArchive.resolve(df.getFileName()), StandardCopyOption.REPLACE_EXISTING);
            }
            fsyncDirectory(dailyArchive);
            fsyncDirectory(FileSidecars.dailyBackupDir(dataDir));
        }

        if (accountingRules != null) {
            accountingRules.archiveFileRules(fileId, archiveDir.resolve(fileId + ".accounting.md"));
        }
        DashboardService.store(dataDir, fileId).moveTo(archiveDir.resolve(fileId + ".dashboards.json"));
        BenchmarkService.store(dataDir, fileId).moveTo(archiveDir.resolve(fileId + ".benchmarks.json"));
        YahooOfferService.store(dataDir, fileId).moveTo(archiveDir.resolve(fileId + ".live-quotes.json"));

        fsyncDirectory(archiveDir);
        fsyncDirectory(deletedRoot);
        fsyncDirectory(dataDir.resolve("backups"));
        return keptSnapshots + keptDaily;
    }

    private int countRegularFiles(Path dir) throws IOException {
        if (!Files.isDirectory(dir, LinkOption.NOFOLLOW_LINKS)) {
            return 0;
        }
        try (Stream<Path> stream = Files.list(dir)) {
            return (int) stream.filter(f -> Files.isRegularFile(f, LinkOption.NOFOLLOW_LINKS)).count();
        }
    }

    private int deleteSnapshotDirSafely(Path dataDir, String fileId) throws IOException {
        Path backupsRoot = dataDir.resolve("backups").toAbsolutePath().normalize();
        Path snapshotDir = FileSidecars.snapshotDir(dataDir, fileId).toAbsolutePath().normalize();
        if (!snapshotDir.startsWith(backupsRoot) || !backupsRoot.equals(snapshotDir.getParent())) {
            throw new InvalidQueryException("Invalid snapshot directory for fileId '" + fileId + "'.");
        }
        evictSnapshotCacheUnder(snapshotDir);
        if (!Files.exists(snapshotDir, LinkOption.NOFOLLOW_LINKS)) {
            return 0;
        }
        if (Files.isSymbolicLink(snapshotDir)) {
            Files.deleteIfExists(snapshotDir);
            fsyncDirectory(backupsRoot);
            return 0;
        }
        int deletedFiles = 0;
        List<Path> entries;
        try (Stream<Path> walk = Files.walk(snapshotDir)) {
            entries = walk.sorted(Comparator.reverseOrder()).toList();
        }
        for (Path entry : entries) {
            Path norm = entry.toAbsolutePath().normalize();
            if (!norm.startsWith(snapshotDir)) {
                throw new InvalidQueryException("Refusing path outside snapshot directory: " + entry);
            }
            if (Files.isRegularFile(norm, LinkOption.NOFOLLOW_LINKS)) {
                if (Files.deleteIfExists(norm)) {
                    deletedFiles++;
                }
            } else {
                Files.deleteIfExists(norm);
            }
        }
        fsyncDirectory(backupsRoot);
        return deletedFiles;
    }

    private void evictSnapshotCacheUnder(Path dir) {
        Path norm = dir.toAbsolutePath().normalize();
        snapshotShaCache.keySet().removeIf(k -> k.path().toAbsolutePath().normalize().startsWith(norm));
    }

    /**
     * Deletes a pre-write snapshot that the write it was taken for did not need after all (nothing was
     * saved, or the save failed and the client was rolled back), but only while the live file still holds
     * exactly the snapshot's content, so no restore point of another state is ever lost. Best effort.
     * Caller MUST hold {@code managed.lock().writeLock()}.
     */
    public void discardSnapshotIfUnchanged(ManagedPortfolio managed, String backupId) {
        Path backupDir = snapshotDirFor(managed.path().getParent(), managed.fileId());
        Path snapshotFile = backupDir.resolve(backupId);
        try {
            if (Files.isRegularFile(managed.path())
                    && computeSha256(snapshotFile).equals(computeSha256(managed.path()))) {
                Files.deleteIfExists(snapshotFile);
                fsyncDirectory(backupDir);
                snapshotShaCache.keySet().removeIf(k -> k.path().equals(snapshotFile));
                log.info("Discarded unused pre-write snapshot '{}' for portfolio '{}'", backupId, managed.fileId());
            }
        } catch (IOException e) {
            log.warn("Could not discard pre-write snapshot '{}' for '{}': {}", backupId, managed.fileId(), e.getMessage());
        }
    }

    public Path resolveBackupPath(Path dataDir, String fileId, String backupId) throws IOException {
        validateBackupId(backupId);
        Path backupDir = snapshotDirFor(dataDir, fileId).toAbsolutePath().normalize();
        Path backupFile = backupDir.resolve(backupId).toAbsolutePath().normalize();
        if (!backupFile.startsWith(backupDir) || !backupFile.getParent().equals(backupDir)) {
            throw new InvalidQueryException("Invalid backupId: path traversal is not allowed.");
        }
        // Fix #10: Reject symlinks and verify real path stays strictly inside backupDir
        if (!Files.isRegularFile(backupFile, LinkOption.NOFOLLOW_LINKS)) {
            if (Files.isSymbolicLink(backupFile)) {
                throw new InvalidQueryException("Invalid backupId: symbolic links are not allowed.");
            }
            throw new PortfolioNotFoundException(ErrorCode.BACKUP_NOT_FOUND, java.util.Map.of("backup", backupId),
                "Backup '" + backupId + "' not found for file '" + fileId + "'.");
        }
        Path realDir = backupDir.toRealPath();
        Path realFile = backupFile.toRealPath();
        if (!realFile.startsWith(realDir) || !realFile.getParent().equals(realDir)) {
            throw new InvalidQueryException("Invalid backupId: symlink escape is not allowed.");
        }
        return realFile;
    }

    public List<BackupInfo> listBackups(Path dataDir, String fileId) throws IOException {
        Path backupDir = snapshotDirFor(dataDir, fileId);
        if (!Files.isDirectory(backupDir)) {
            return List.of();
        }
        List<BackupInfo> result = new ArrayList<>();
        try (Stream<Path> stream = Files.list(backupDir)) {
            List<Path> files = stream
                .filter(f -> Files.isRegularFile(f, LinkOption.NOFOLLOW_LINKS))
                .toList();
            for (Path f : files) {
                String id = f.getFileName().toString();
                if (!SAFE_BACKUP_ID.matcher(id).matches()) continue;
                Instant created = snapshotCreatedAt(f);
                long size = Files.size(f);
                SnapshotKey key = new SnapshotKey(f, size, Files.getLastModifiedTime(f).toInstant());
                String sha = snapshotShaCache.get(key);
                if (sha == null) {
                    sha = computeSha256(f);
                    snapshotShaCache.put(key, sha);
                }
                result.add(new BackupInfo(id, created, size, sha));
            }
        }
        result.sort(Comparator.comparing(BackupInfo::backupId).reversed());
        return result;
    }

    /**
     * Restores a Pre-Write Snapshot Backup atomically under writeLock after taking a pre-restore safety snapshot.
     * Copies & validates backupFile -> tmp BEFORE taking pre-restore snapshot (Fix #4),
     * computes mtime/SHA from tmp BEFORE rename (Fix #1), and re-checks guard immediately before rename (Fix #3).
     */
    public RestoreResult restoreBackup(ManagedPortfolio managed, String backupId) throws IOException {
        Path target = managed.path();
        Path backupFile = resolveBackupPath(target.getParent(), managed.fileId(), backupId);

        String fileName = target.getFileName().toString();
        Path tmpFile = target.resolveSibling("." + fileName + ".restore.tmp");
        try {
            // Fix #4: Copy backupFile -> tmp & validate BEFORE creating pre-restore snapshot (so pruning cannot delete source)
            Files.copy(backupFile, tmpFile, StandardCopyOption.REPLACE_EXISTING);
            fsyncFile(tmpFile);

            // Fix #1: Compute mtime & SHA from tmpFile BEFORE rename
            Instant newMtime = Files.getLastModifiedTime(tmpFile).toInstant();
            String newSha = computeSha256(tmpFile);

            // Validate restored file loads cleanly via PP Core before touching live file
            Client reloaded = adapter.load(tmpFile, managed.password());

            // Take durable pre-restore safety snapshot (also verifies optimistic guard)
            String preRestoreBackupId = createPreWriteSnapshot(managed, backupId);

            // Fix #3: Re-verify optimistic guard immediately before atomic rename
            verifyOptimisticGuard(managed);

            moveAtomically(tmpFile, target);
            fsyncDirectory(target.getParent());

            managed.updateState(reloaded, newMtime, newSha);
            log.info("Restored portfolio '{}' from backup '{}' (preRestore='{}', revision={})",
                managed.fileId(), backupId, preRestoreBackupId, managed.revision());
            return new RestoreResult(managed.fileId(), backupId, preRestoreBackupId, managed.revision());
        } finally {
            Files.deleteIfExists(tmpFile);
        }
    }

    /**
     * Verifies the on-disk file still exists and matches the exact mtime & SHA-256 we loaded.
     * Fix #6: Missing/deleted file is treated as a 409 conflict (never silently resurrected).
     */
    public void verifyOptimisticGuard(ManagedPortfolio managed) throws IOException {
        Path target = managed.path();
        if (!Files.exists(target)) {
            throw new OptimisticLockConflictException(ErrorCode.FILE_MISSING, java.util.Map.of("file", managed.fileId()),
                "Target portfolio file '" + managed.fileId()
                    + "' no longer exists on disk (externally deleted or renamed). Refusing to write."
            );
        }
        Instant diskMtime = Files.getLastModifiedTime(target).toInstant();
        String diskSha = computeSha256(target);
        boolean mtimeDiffers = !diskMtime.equals(managed.loadedMtime());
        boolean hashDiffers = !diskSha.equals(managed.loadedSha256());
        if (mtimeDiffers || hashDiffers) {
            throw externalChange(managed, "(disk mtime/hash differs from loaded state). Refusing to overwrite.");
        }
    }

    /**
     * The 409 for a file that differs from the loaded state: FILE_CHANGED while the watcher reloads it, or
     * FILE_UNREADABLE when the external version does not load, so a retry cannot help (#224).
     */
    static OptimisticLockConflictException externalChange(ManagedPortfolio managed, String detail) {
        if (managed.unreadableError() != null) {
            return new OptimisticLockConflictException(ErrorCode.FILE_UNREADABLE, java.util.Map.of("file", managed.fileId()),
                "Portfolio file '" + managed.fileId() + "' on disk cannot be read (" + managed.unreadableError()
                    + "); Folio shows the last loaded state. Repair the file or restore a backup. Refusing to write.");
        }
        return new OptimisticLockConflictException(ErrorCode.FILE_CHANGED, java.util.Map.of("file", managed.fileId()),
            "External modification detected for '" + managed.fileId() + "' " + detail);
    }

    public static void validateBackupId(String backupId) {
        if (backupId == null || backupId.isBlank()
                || backupId.contains("..") || backupId.contains("/") || backupId.contains("\\")
                || !SAFE_BACKUP_ID.matcher(backupId).matches()) {
            throw new InvalidQueryException("Invalid backupId '" + backupId + "'.");
        }
    }

    public static Path snapshotDirFor(Path dataDir, String fileId) {
        return FileSidecars.snapshotDir(dataDir, fileId);
    }

    private void pruneWriteSnapshots(Path backupDir, String protectedBackupId) {
        try (Stream<Path> stream = Files.list(backupDir)) {
            List<Path> files = stream
                .filter(f -> Files.isRegularFile(f, LinkOption.NOFOLLOW_LINKS))
                .toList();
            List<SnapshotRetention.Snapshot> snapshots = new ArrayList<>(files.size());
            for (Path f : files) {
                snapshots.add(new SnapshotRetention.Snapshot(f.getFileName().toString(), snapshotCreatedAt(f)));
            }
            Set<String> kept = snapshotRetention.selectKept(snapshots,
                protectedBackupId == null ? Set.of() : Set.of(protectedBackupId));
            for (Path f : files) {
                if (!kept.contains(f.getFileName().toString())) {
                    Files.deleteIfExists(f);
                }
            }
            snapshotShaCache.keySet().removeIf(k -> k.path().startsWith(backupDir) && !Files.exists(k.path()));
        } catch (IOException ignored) {
            // Best-effort retention pruning
        }
    }

    /**
     * Snapshot time from the backupId prefix; the file mtime is the snapshotted file's own mtime
     * (copied with COPY_ATTRIBUTES), so it is only a fallback for foreign file names.
     */
    private static Instant snapshotCreatedAt(Path file) throws IOException {
        String name = file.getFileName().toString();
        int dash = name.indexOf('-');
        if (dash > 0) {
            try {
                return Instant.from(SNAPSHOT_TS.parse(name.substring(0, dash)));
            } catch (DateTimeParseException ignored) {
                // fall through
            }
        }
        return Files.getLastModifiedTime(file).toInstant();
    }

    private static void fsyncFile(Path file) throws IOException {
        try (FileChannel channel = FileChannel.open(file, StandardOpenOption.WRITE)) {
            channel.force(true);
        }
    }

    private static void fsyncDirectory(Path dir) {
        if (dir == null) return;
        try (FileChannel channel = FileChannel.open(dir, StandardOpenOption.READ)) {
            channel.force(true);
        } catch (IOException ignored) {
            // Some filesystems (e.g., certain tmpfs/Windows) do not support directory fsync
        }
    }

    private static void moveAtomically(Path tmpFile, Path target) throws IOException {
        try {
            Files.move(tmpFile, target, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
        } catch (AtomicMoveNotSupportedException e) {
            Files.move(tmpFile, target, StandardCopyOption.REPLACE_EXISTING);
        }
    }

    private void writeDailyBackup(ManagedPortfolio managed) {
        try {
            Path target = managed.path();
            Path backupDir = FileSidecars.dailyBackupDir(target.getParent());
            Files.createDirectories(backupDir);

            String name = target.getFileName().toString();
            int dot = name.lastIndexOf('.');
            String ext = dot >= 0 ? name.substring(dot) : ".portfolio";
            Path backupFile = backupDir.resolve(managed.fileId() + "-" + LocalDate.now() + ext);
            if (!Files.exists(backupFile)) {
                Files.copy(target, backupFile, StandardCopyOption.REPLACE_EXISTING);
                fsyncFile(backupFile);
                fsyncDirectory(backupDir);
            }
            pruneOldBackups(backupDir);
        } catch (IOException e) {
            log.warn("Failed to create daily backup for '{}': {}", managed.fileId(), e.getMessage());
        }
    }

    private void pruneOldBackups(Path backupDir) {
        Instant cutoff = Instant.now().minus(backupRetentionDays, ChronoUnit.DAYS);
        try (Stream<Path> stream = Files.list(backupDir)) {
            stream.filter(Files::isRegularFile).forEach(file -> {
                try {
                    if (Files.getLastModifiedTime(file).toInstant().isBefore(cutoff)) {
                        Files.deleteIfExists(file);
                    }
                } catch (IOException ignored) {
                    // Best-effort cleanup
                }
            });
        } catch (IOException ignored) {
            // Best-effort cleanup
        }
    }

    public static String sha256(byte[] bytes) {
        try {
            return hex(MessageDigest.getInstance("SHA-256").digest(bytes));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 not available", e);
        }
    }

    private static String hex(byte[] hash) {
        StringBuilder sb = new StringBuilder(hash.length * 2);
        for (byte b : hash) {
            sb.append(String.format("%02x", b));
        }
        return sb.toString();
    }

    public static String computeSha256(Path path) throws IOException {
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            try (InputStream in = Files.newInputStream(path)) {
                byte[] buf = new byte[8192];
                int read;
                while ((read = in.read(buf)) != -1) {
                    digest.update(buf, 0, read);
                }
            }
            return hex(digest.digest());
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 not available", e);
        }
    }
}
