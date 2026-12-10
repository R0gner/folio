package dev.folio.service;

import dev.folio.core.PortfolioClientAdapter;
import dev.folio.service.ServiceExceptions.OptimisticLockConflictException;
import java.io.IOException;
import java.io.InputStream;
import java.nio.channels.FileChannel;
import java.nio.file.AtomicMoveNotSupportedException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.nio.file.StandardOpenOption;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Instant;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.stream.Stream;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * Atomic, conflict-guarded file persistence for Portfolio Performance files.
 * Enforces: optimistic mtime/SHA-256 guard -> optional daily backup -> sibling .tmp -> fsync -> atomic move.
 */
public class PersistenceService {

    private static final Logger log = LoggerFactory.getLogger(PersistenceService.class);

    private final PortfolioClientAdapter adapter;
    private final boolean backupEnabled;
    private final int backupRetentionDays;

    public PersistenceService(PortfolioClientAdapter adapter, boolean backupEnabled, int backupRetentionDays) {
        this.adapter = adapter;
        this.backupEnabled = backupEnabled;
        this.backupRetentionDays = Math.max(1, backupRetentionDays);
    }

    /**
     * Saves the managed portfolio atomically. Caller MUST hold {@code managed.lock().writeLock()}.
     */
    public void saveAtomically(ManagedPortfolio managed) throws IOException {
        Path target = managed.path();

        // Optimistic guard: verify on-disk file hasn't changed externally since we loaded it
        if (Files.exists(target)) {
            Instant diskMtime = Files.getLastModifiedTime(target).toInstant();
            String diskSha = computeSha256(target);
            boolean mtimeDiffers = !diskMtime.equals(managed.loadedMtime());
            boolean hashDiffers = !diskSha.equals(managed.loadedSha256());
            if (mtimeDiffers || hashDiffers) {
                throw new OptimisticLockConflictException(
                    "External modification detected for '" + managed.fileId()
                        + "' (disk mtime/hash differs from loaded state). Refusing to overwrite."
                );
            }
        }

        if (backupEnabled && Files.exists(target)) {
            writeDailyBackup(managed);
        }

        String fileName = target.getFileName().toString();
        Path tmpFile = target.resolveSibling("." + fileName + ".folio.tmp");
        try {
            adapter.save(managed.client(), tmpFile, managed.password());

            // Force file contents to durable storage before atomic rename
            try (FileChannel channel = FileChannel.open(tmpFile, StandardOpenOption.WRITE)) {
                channel.force(true);
            }

            try {
                Files.move(tmpFile, target, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
            } catch (AtomicMoveNotSupportedException e) {
                Files.move(tmpFile, target, StandardCopyOption.REPLACE_EXISTING);
            }

            Instant newMtime = Files.getLastModifiedTime(target).toInstant();
            String newSha = computeSha256(target);
            managed.markSaved(newMtime, newSha);
            log.info("Atomically saved portfolio '{}' (revision={})", managed.fileId(), managed.revision());
        } finally {
            Files.deleteIfExists(tmpFile);
        }
    }

    private void writeDailyBackup(ManagedPortfolio managed) {
        try {
            Path target = managed.path();
            Path backupDir = target.getParent().resolve(".backups");
            Files.createDirectories(backupDir);

            String name = target.getFileName().toString();
            int dot = name.lastIndexOf('.');
            String ext = dot >= 0 ? name.substring(dot) : ".portfolio";
            Path backupFile = backupDir.resolve(managed.fileId() + "-" + LocalDate.now() + ext);
            if (!Files.exists(backupFile)) {
                Files.copy(target, backupFile, StandardCopyOption.REPLACE_EXISTING);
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
            byte[] hash = digest.digest();
            StringBuilder sb = new StringBuilder(hash.length * 2);
            for (byte b : hash) {
                sb.append(String.format("%02x", b));
            }
            return sb.toString();
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 not available", e);
        }
    }
}
