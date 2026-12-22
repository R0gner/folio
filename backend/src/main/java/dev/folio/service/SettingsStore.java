package dev.folio.service;

import dev.folio.core.ErrorCode;
import dev.folio.core.model.Nullable;
import dev.folio.service.ServiceExceptions.RevisionConflictException;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.channels.FileChannel;
import java.nio.charset.StandardCharsets;
import java.nio.file.AtomicMoveNotSupportedException;
import java.nio.file.Files;
import java.nio.file.NoSuchFileException;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.nio.file.StandardOpenOption;
import java.nio.file.attribute.FileAttribute;
import java.nio.file.attribute.PosixFilePermissions;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.Arrays;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.Consumer;
import java.util.function.UnaryOperator;

/**
 * The one write path for settings documents beside the portfolios (accounting rules, dashboards, quote source
 * state, error log): portfolio files go through {@link MutationExecutor}, everything else Folio stores goes through here.
 *
 * <p>An {@link #update} reads the document from disk under a per-document lock, checks the caller's expected
 * revision (409 with the store's conflict code, e.g. {@code rules-changed}, on a mismatch), applies the change to that fresh copy (a change that
 * throws leaves memory and disk untouched: validate all, then apply), and replaces the file atomically (temp
 * file, fsync, atomic move, directory fsync). The revision is a hash of the document's bytes, so an edit made
 * outside Folio is a conflict too, and an absent document has revision {@value #ABSENT}.
 */
public final class SettingsStore<T> {

    /** Revision of a document that does not exist yet. */
    public static final String ABSENT = "0";

    /** One lock per document path, shared by every store instance (two services, two tests, one file). */
    private static final Map<Path, Object> LOCKS = new ConcurrentHashMap<>();

    /** Bytes of a document and back. {@code decode} gets the stored bytes, {@code empty} stands for "absent". */
    public interface Codec<T> {
        T decode(byte[] bytes) throws IOException;

        byte[] encode(T value) throws IOException;

        T empty();
    }

    /** A document's value with its revision; {@code exists} is false while the file is absent. */
    public record Versioned<T>(T value, String revision, boolean exists) {}

    private final Path file;
    private final Codec<T> codec;
    private final boolean ownerOnly;
    private final String name;
    private final @Nullable ErrorCode conflictCode;

    private SettingsStore(Path file, Codec<T> codec, boolean ownerOnly, String name,
                          @Nullable ErrorCode conflictCode) {
        this.file = file.toAbsolutePath().normalize();
        this.codec = codec;
        this.ownerOnly = ownerOnly;
        this.name = name;
        this.conflictCode = conflictCode;
    }

    /**
     * A document stored with {@code codec}; {@code ownerOnly} files get mode 0600 (credentials). {@code conflictCode}
     * is the 409 code of a stale expected version (one per document kind: {@code rules-changed}, {@code keys-changed}).
     */
    public static <T> SettingsStore<T> of(Path file, String name, Codec<T> codec, boolean ownerOnly,
                                          ErrorCode conflictCode) {
        return new SettingsStore<>(file, codec, ownerOnly, name, conflictCode);
    }

    /** A document whose updates never state an expected revision, so it has no conflict to report. */
    public static <T> SettingsStore<T> of(Path file, String name, Codec<T> codec) {
        return new SettingsStore<>(file, codec, false, name, null);
    }

    /** A UTF-8 text document (absent = empty string). {@code name} appears in conflict errors. */
    public static SettingsStore<String> text(Path file, String name, ErrorCode conflictCode) {
        return new SettingsStore<>(file, new Codec<>() {
            @Override
            public String decode(byte[] bytes) {
                return new String(bytes, StandardCharsets.UTF_8);
            }

            @Override
            public byte[] encode(String value) {
                return value.getBytes(StandardCharsets.UTF_8);
            }

            @Override
            public String empty() {
                return "";
            }
        }, false, name, conflictCode);
    }

    public Path file() {
        return file;
    }

    /** The document as stored now, decoded into a fresh value the caller may keep. */
    public Versioned<T> read() throws IOException {
        byte[] bytes = readBytes(file);
        return versioned(bytes);
    }

    /** {@link #update(String, UnaryOperator, Consumer)} without a commit hook. */
    public Versioned<T> update(@Nullable String expectedRevision, UnaryOperator<T> change) throws IOException {
        return update(expectedRevision, change, committed -> {});
    }

    /**
     * Applies {@code change} to a fresh copy of the stored document and saves the result atomically.
     *
     * @param expectedRevision the revision the caller's edit is based on; null skips the check (last write wins,
     *     still atomic and serialized)
     * @param change validates and returns the new value; when it throws, nothing is written
     * @param afterCommit runs with the saved value before the document lock is released, so side effects of
     *     concurrent updates (e.g. handing keys to PP core) happen in commit order
     */
    public Versioned<T> update(@Nullable String expectedRevision, UnaryOperator<T> change, Consumer<T> afterCommit)
            throws IOException {
        synchronized (LOCKS.computeIfAbsent(file, p -> new Object())) {
            byte[] before = readBytes(file);
            String current = revisionOf(before);
            requireRevision(expectedRevision, current, conflictCode, Map.of("document", name, "version", current),
                "The " + name + " changed since version " + expectedRevision + " was read (now " + current
                    + "). Read it again and reapply the change.");
            T base = before == null ? codec.empty() : codec.decode(before);
            T next = change.apply(base);
            byte[] after = codec.encode(next);
            if (before == null || !Arrays.equals(before, after)) writeAtomically(file, after, ownerOnly);
            afterCommit.accept(next);
            return new Versioned<>(next, revisionOf(after), true);
        }
    }

    /**
     * Throws the 409 conflict ({@code code}, e.g. {@code rules-changed}) when {@code expected} is given and differs
     * from {@code current}; {@code params} should carry the current version so a client can show or reload it.
     */
    public static void requireRevision(@Nullable String expected, String current, ErrorCode code,
                                       Map<String, Object> params, String message) {
        if (expected == null || expected.isBlank() || expected.equals(current)) return;
        throw new RevisionConflictException(code, params, message);
    }

    /** Deletes the stored document under its per-document lock. Returns true if a file was deleted. */
    public boolean delete() throws IOException {
        synchronized (LOCKS.computeIfAbsent(file, p -> new Object())) {
            boolean deleted = Files.deleteIfExists(file);
            if (deleted) {
                fsyncDirectory(file.getParent());
            }
            return deleted;
        }
    }

    /** Moves the stored document to {@code target} under its per-document lock. Returns true if moved. */
    public boolean moveTo(Path target) throws IOException {
        synchronized (LOCKS.computeIfAbsent(file, p -> new Object())) {
            if (!Files.exists(file)) {
                return false;
            }
            Path targetParent = target.toAbsolutePath().getParent();
            if (targetParent != null) {
                Files.createDirectories(targetParent);
            }
            Files.move(file, target, StandardCopyOption.REPLACE_EXISTING);
            fsyncDirectory(targetParent);
            fsyncDirectory(file.getParent());
            return true;
        }
    }

    /** Revision of stored bytes: the first 16 hex digits of their SHA-256, {@value #ABSENT} for no document. */
    public static String revisionOf(byte @Nullable [] bytes) {
        if (bytes == null) return ABSENT;
        try {
            byte[] hash = MessageDigest.getInstance("SHA-256").digest(bytes);
            return java.util.HexFormat.of().formatHex(hash, 0, 8);
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    private Versioned<T> versioned(byte @Nullable [] bytes) throws IOException {
        return bytes == null
            ? new Versioned<>(codec.empty(), ABSENT, false)
            : new Versioned<>(codec.decode(bytes), revisionOf(bytes), true);
    }

    private static byte @Nullable [] readBytes(Path file) throws IOException {
        try {
            return Files.readAllBytes(file);
        } catch (NoSuchFileException e) {
            return null;
        }
    }

    /**
     * Replaces {@code target} with {@code bytes} so that a crash leaves either the old or the new content: a
     * sibling temp file, fsynced, then an atomic move and a directory fsync. Callers serialize per target (the temp
     * name is fixed).
     */
    static void writeAtomically(Path target, byte[] bytes, boolean ownerOnly) throws IOException {
        Path dir = target.toAbsolutePath().getParent();
        Files.createDirectories(dir);
        Path tmp = dir.resolve("." + target.getFileName() + ".tmp");
        try {
            Files.deleteIfExists(tmp);
            Set<StandardOpenOption> options = Set.of(StandardOpenOption.CREATE_NEW, StandardOpenOption.WRITE);
            FileAttribute<?>[] attrs = ownerOnly && dir.getFileSystem().supportedFileAttributeViews().contains("posix")
                ? new FileAttribute<?>[] {PosixFilePermissions.asFileAttribute(PosixFilePermissions.fromString("rw-------"))}
                : new FileAttribute<?>[0];
            try (FileChannel channel = FileChannel.open(tmp, options, attrs)) {
                ByteBuffer buffer = ByteBuffer.wrap(bytes);
                while (buffer.hasRemaining()) channel.write(buffer);
                channel.force(true);
            }
            try {
                Files.move(tmp, target, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
            } catch (AtomicMoveNotSupportedException e) {
                Files.move(tmp, target, StandardCopyOption.REPLACE_EXISTING);
            }
            fsyncDirectory(dir);
        } finally {
            Files.deleteIfExists(tmp);
        }
    }

    private static void fsyncDirectory(Path dir) {
        if (dir == null) return;
        try (FileChannel channel = FileChannel.open(dir, StandardOpenOption.READ)) {
            channel.force(true);
        } catch (IOException ignored) {
            // some file systems cannot fsync a directory
        }
    }
}
