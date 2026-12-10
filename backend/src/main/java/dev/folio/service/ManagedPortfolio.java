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
    private final AtomicLong revision = new AtomicLong(1);

    private Client client;
    private Instant loadedMtime;
    private String loadedSha256;

    public ManagedPortfolio(String fileId, Path path, boolean encrypted, char[] password,
                            Client client, Instant loadedMtime, String loadedSha256) {
        this.fileId = fileId;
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

    /** Must only be called while holding the write lock. */
    public void updateState(Client newClient, Instant newMtime, String newSha256) {
        this.client = newClient;
        this.loadedMtime = newMtime;
        this.loadedSha256 = newSha256;
        this.revision.incrementAndGet();
    }

    /** Must only be called while holding the write lock. */
    public void markSaved(Instant newMtime, String newSha256) {
        this.loadedMtime = newMtime;
        this.loadedSha256 = newSha256;
        this.revision.incrementAndGet();
    }
}
