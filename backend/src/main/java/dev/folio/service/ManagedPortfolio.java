package dev.folio.service;

import java.nio.file.Path;
import java.time.Instant;
import java.util.concurrent.atomic.AtomicLong;
import java.util.concurrent.locks.ReentrantReadWriteLock;
import name.abuchen.portfolio.model.Client;

/**
 * Holds a loaded Portfolio Performance Client together with its concurrency lock,
 * revision counter, and optimistic file-state metadata (mtime + SHA-256).
 */
public final class ManagedPortfolio {

    private final String fileId;
    private final Path path;
    private final boolean encrypted;
    private final char[] password;
    private final ReentrantReadWriteLock lock = new ReentrantReadWriteLock();
    private final AtomicLong revision;

    private Client client;
    private Instant loadedMtime;
    private String loadedSha256;
    private volatile String poisonedReason;
    /** Parse error of the file on disk after an external change; null while disk and loaded state agree. */
    private volatile String unreadableError;
    /** SHA-256 of the broken on-disk bytes when {@link #unreadableError} was recorded. */
    private volatile String unreadableSha256;
    /** Set once the file is unregistered/deleted so concurrent waiters receive 404 file-not-found. */
    private volatile boolean deleted;

    public ManagedPortfolio(String fileId, Path path, boolean encrypted, char[] password,
                            Client client, Instant loadedMtime, String loadedSha256, long firstRevision) {
        this.fileId = fileId;
        this.revision = new AtomicLong(firstRevision);
        this.path = path;
        this.encrypted = encrypted;
        this.password = password;
        this.client = client;
        this.loadedMtime = loadedMtime;
        this.loadedSha256 = loadedSha256;
    }

    public String fileId() { return fileId; }
    public Path path() { return path; }
    public boolean encrypted() { return encrypted; }
    public char[] password() { return password; }
    public ReentrantReadWriteLock lock() { return lock; }
    public long revision() { return revision.get(); }

    public Client client() { return client; }
    public Instant loadedMtime() { return loadedMtime; }
    public String loadedSha256() { return loadedSha256; }
    public boolean isPoisoned() { return poisonedReason != null; }
    public String poisonedReason() { return poisonedReason; }
    public String unreadableError() { return unreadableError; }
    public String unreadableSha256() { return unreadableSha256; }
    public boolean isDeleted() { return deleted; }

    /** The file on disk changed and no longer loads; Folio keeps serving the loaded state. Write lock only. */
    public void markUnreadable(String error) {
        markUnreadable(error, null);
    }

    /** The file on disk changed and no longer loads; records the unreadable bytes' SHA-256 for safe deletion. Write lock only. */
    public void markUnreadable(String error, String diskSha256) {
        this.unreadableError = error == null || error.isBlank() ? "unreadable" : error;
        this.unreadableSha256 = diskSha256;
    }

    /** Marks this portfolio deleted so threads that waited on its lock fail with 404. Write lock only. */
    public void markDeleted() {
        this.deleted = true;
    }

    /** Must only be called while holding the write lock. */
    public void poison(String reason) {
        this.poisonedReason = reason;
    }

    /** Must only be called while holding the write lock. */
    public void updateState(Client newClient, Instant newMtime, String newSha256) {
        this.client = newClient;
        this.loadedMtime = newMtime;
        this.loadedSha256 = newSha256;
        this.poisonedReason = null;
        this.unreadableError = null;
        this.unreadableSha256 = null;
        this.revision.incrementAndGet();
    }

    /** Restores previous in-memory Client without bumping revision (rollback after failed save). */
    public void rollbackState(Client restoredClient, Instant prevMtime, String prevSha256) {
        this.client = restoredClient;
        this.loadedMtime = prevMtime;
        this.loadedSha256 = prevSha256;
        this.poisonedReason = null;
    }

    /** The file on disk got a new mtime but holds the loaded content. Must only be called while holding the write lock. */
    public void adoptMtime(Instant diskMtime) {
        this.loadedMtime = diskMtime;
        this.unreadableError = null;
        this.unreadableSha256 = null;
    }

    /** Must only be called while holding the write lock. */
    public void markSaved(Instant newMtime, String newSha256) {
        this.loadedMtime = newMtime;
        this.loadedSha256 = newSha256;
        this.unreadableError = null;
        this.unreadableSha256 = null;
        this.revision.incrementAndGet();
    }
}
