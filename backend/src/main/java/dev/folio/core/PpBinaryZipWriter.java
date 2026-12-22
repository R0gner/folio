package dev.folio.core;

import java.io.BufferedOutputStream;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.lang.reflect.Constructor;
import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Method;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.DigestOutputStream;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.EnumSet;
import java.util.List;
import java.util.Set;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.zip.CRC32;
import java.util.zip.Deflater;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import java.util.zip.ZipOutputStream;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.ClientFactory;
import name.abuchen.portfolio.model.SaveFlag;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * Reads and writes Portfolio Performance's unencrypted compressed binary format (ADR 0004).
 *
 * <p>PP core zips its protobuf serialization at single-core deflate level 9, which dominates write
 * latency without shrinking the file compared to level 4. This writer:
 * <ul>
 *   <li>serializes PP's protobuf payload directly into memory (falling back to {@code ClientFactory.exportAs}
 *       if PP's package-private {@code ProtobufWriter} is ever unavailable),</li>
 *   <li>compresses payloads {@code >= 512 KB} across multiple cores in 256 KB blocks with a 32 KB rolling
 *       preset dictionary (RFC 1951 {@code SYNC_FLUSH} per block, standard single-entry {@code data.portfolio}
 *       ZIP readable by unmodified PP core and {@link java.util.zip.ZipFile}),</li>
 *   <li>computes the output file's SHA-256 while streaming bytes to disk so {@code PersistenceService}
 *       avoids a second full read pass before atomic rename, and</li>
 *   <li>loads an unencrypted compressed binary working copy directly from verified in-memory bytes without
 *       creating a temporary file on disk.</li>
 * </ul>
 */
public final class PpBinaryZipWriter {

    private static final Logger log = LoggerFactory.getLogger(PpBinaryZipWriter.class);

    static final int ZIP_LEVEL = 4;
    static final int PARALLEL_THRESHOLD_BYTES = 512 * 1024;
    static final int BLOCK_SIZE_BYTES = 256 * 1024;
    private static final int DICT_SIZE_BYTES = 32 * 1024;
    private static final int MAX_PARALLEL_THREADS = 8;
    private static final String ZIP_ENTRY = "data.portfolio";
    private static final byte[] ZIP_ENTRY_BYTES = ZIP_ENTRY.getBytes(StandardCharsets.UTF_8);
    private static final int IO_BUFFER_BYTES = 1 << 16;

    private static final Method GET_SAVE_FLAGS = saveFlagsAccessor();
    private static final ProtobufAccessor PROTOBUF = protobufAccessor();

    /** Lazily initialized bounded daemon pool shared across parallel saves. */
    private static final class PoolHolder {
        private static final AtomicInteger NEXT_ID = new AtomicInteger(1);
        static final int THREADS = Math.min(Runtime.getRuntime().availableProcessors(), MAX_PARALLEL_THREADS);
        static final ExecutorService POOL = Executors.newFixedThreadPool(THREADS, r -> {
            Thread t = new Thread(r, "folio-zip-" + NEXT_ID.getAndIncrement());
            t.setDaemon(true);
            return t;
        });
    }

    private record ProtobufAccessor(Constructor<?> ctor, Method save, Method load) {
        void save(Client client, OutputStream out) throws IOException {
            try {
                Object writer = ctor.newInstance();
                save.invoke(writer, client, out);
            } catch (InvocationTargetException e) {
                rethrowIoOrRuntime(e.getCause());
            } catch (ReflectiveOperationException e) {
                throw new IllegalStateException("ProtobufWriter.save invocation failed", e);
            }
        }

        Client load(InputStream in) throws IOException {
            try {
                Object writer = ctor.newInstance();
                return (Client) load.invoke(writer, in);
            } catch (InvocationTargetException e) {
                rethrowIoOrRuntime(e.getCause());
                throw new AssertionError("unreachable");
            } catch (ReflectiveOperationException e) {
                throw new IllegalStateException("ProtobufWriter.load invocation failed", e);
            }
        }
    }

    private PpBinaryZipWriter() {}

    /** True when PP would save this client as compressed binary ({@code Client.getSaveFlags()} is package-private). */
    static boolean isCompressedBinary(Client client) {
        return EnumSet.of(SaveFlag.BINARY, SaveFlag.COMPRESSED).equals(saveFlags(client));
    }

    /** How PP loaded or last saved this client; empty when PP does not let us see it. */
    @SuppressWarnings("unchecked")
    static Set<SaveFlag> saveFlags(Client client) {
        if (GET_SAVE_FLAGS == null) return Set.of();
        try {
            return (Set<SaveFlag>) GET_SAVE_FLAGS.invoke(client);
        } catch (ReflectiveOperationException | RuntimeException e) {
            return Set.of();
        }
    }

    /**
     * Loads an unencrypted compressed binary portfolio directly from verified in-memory bytes, matching
     * {@code ClientFactory.load} (including {@code SaveFlag.BINARY} + {@code SaveFlag.COMPRESSED} and model
     * upgrade). Returns {@code null} when the bytes are not an unencrypted compressed binary ZIP or when
     * reflective access is unavailable, so the caller can fall back to {@code ClientFactory.load}.
     */
    @SuppressWarnings("unchecked")
    static Client tryLoadCompressedBinary(byte[] bytes) throws IOException {
        if (PROTOBUF == null || GET_SAVE_FLAGS == null) return null;
        if (bytes == null || bytes.length < 4
                || bytes[0] != 'P' || bytes[1] != 'K' || bytes[2] != 3 || bytes[3] != 4) {
            return null;
        }
        try (ZipInputStream zip = new ZipInputStream(new ByteArrayInputStream(bytes))) {
            ZipEntry entry = zip.getNextEntry();
            if (entry == null || !entry.getName().endsWith(".portfolio")) {
                return null;
            }
            Client client = PROTOBUF.load(zip);
            try {
                Set<SaveFlag> flags = (Set<SaveFlag>) GET_SAVE_FLAGS.invoke(client);
                flags.add(SaveFlag.COMPRESSED);
            } catch (ReflectiveOperationException | RuntimeException e) {
                return null;
            }
            return client;
        }
    }

    /**
     * Same content as {@code ClientFactory.save} for a compressed binary client; the client's save flags
     * stay unchanged. Returns the lowercase hex SHA-256 of {@code targetFile}.
     */
    static String write(Client client, Path targetFile) throws IOException {
        byte[] raw = serializeBinary(client, targetFile);
        return writeRaw(raw, targetFile, PARALLEL_THRESHOLD_BYTES, BLOCK_SIZE_BYTES);
    }

    private record ParallelDeflateResult(List<byte[]> chunks, long crc32) {}

    /** Package-private hook so tests can exercise both single-core and multi-block parallel ZIP paths. */
    static String writeRaw(byte[] raw, Path targetFile, int parallelThreshold, int blockSize) throws IOException {
        boolean useParallel = raw.length > 0
            && raw.length >= parallelThreshold
            && Runtime.getRuntime().availableProcessors() >= 2;
        if (useParallel) {
            ParallelDeflateResult result = deflateParallel(raw, blockSize);
            long totalCompressed = 0L;
            for (byte[] chunk : result.chunks()) {
                totalCompressed += chunk.length;
            }
            int localHeaderLen = 30 + ZIP_ENTRY_BYTES.length;
            if (totalCompressed <= 0x7FFF_FFFFL && (long) localHeaderLen + totalCompressed <= 0x7FFF_FFFFL) {
                return writePreDeflatedZip(targetFile, result.chunks(), (int) totalCompressed, raw.length, result.crc32());
            }
        }
        return writeSingleCoreZip(raw, targetFile);
    }

    private static byte[] serializeBinary(Client client, Path targetFile) throws IOException {
        if (PROTOBUF != null) {
            ByteArrayOutputStream baos = new ByteArrayOutputStream(256 * 1024);
            PROTOBUF.save(client, baos);
            return baos.toByteArray();
        }
        Path raw = targetFile.resolveSibling(targetFile.getFileName() + ".bin");
        try {
            ClientFactory.exportAs(client, raw.toFile(), null, EnumSet.of(SaveFlag.BINARY));
            return Files.readAllBytes(raw);
        } finally {
            Files.deleteIfExists(raw);
        }
    }

    private static ParallelDeflateResult deflateParallel(byte[] raw, int blockSize) throws IOException {
        int effectiveBlock = Math.max(DICT_SIZE_BYTES, blockSize);
        int nBlocks = (raw.length + effectiveBlock - 1) / effectiveBlock;
        List<Future<byte[]>> futures = new ArrayList<>(nBlocks);
        for (int b = 0; b < nBlocks; b++) {
            final int off = b * effectiveBlock;
            final int len = Math.min(effectiveBlock, raw.length - off);
            final boolean last = (b == nBlocks - 1);
            final int dictLen = Math.min(DICT_SIZE_BYTES, off);
            final int dictOff = off - dictLen;
            futures.add(PoolHolder.POOL.submit(() -> deflateBlock(raw, off, len, dictOff, dictLen, last)));
        }
        // Compute CRC32 on the calling thread while worker threads deflate in parallel.
        CRC32 crc = new CRC32();
        crc.update(raw);
        long crcVal = crc.getValue();

        List<byte[]> chunks = new ArrayList<>(nBlocks);
        try {
            for (Future<byte[]> f : futures) {
                chunks.add(f.get());
            }
            return new ParallelDeflateResult(chunks, crcVal);
        } catch (InterruptedException e) {
            for (Future<byte[]> f : futures) {
                f.cancel(true);
            }
            Thread.currentThread().interrupt();
            throw new IOException("Interrupted while compressing portfolio", e);
        } catch (ExecutionException e) {
            for (Future<byte[]> f : futures) {
                f.cancel(true);
            }
            rethrowIoOrRuntime(e.getCause());
            throw new IOException("Parallel compression failed", e.getCause());
        }
    }

    private static byte[] deflateBlock(byte[] raw, int off, int len, int dictOff, int dictLen, boolean last) {
        Deflater deflater = new Deflater(ZIP_LEVEL, true);
        try {
            if (dictLen > 0) {
                deflater.setDictionary(raw, dictOff, dictLen);
            }
            deflater.setInput(raw, off, len);
            ByteArrayOutputStream baos = new ByteArrayOutputStream(Math.max(1024, len / 2));
            byte[] buf = new byte[16384];
            if (last) {
                deflater.finish();
                while (!deflater.finished()) {
                    int n = deflater.deflate(buf);
                    if (n > 0) {
                        baos.write(buf, 0, n);
                    }
                }
            } else {
                int n;
                while ((n = deflater.deflate(buf, 0, buf.length, Deflater.SYNC_FLUSH)) > 0) {
                    baos.write(buf, 0, n);
                }
            }
            return baos.toByteArray();
        } finally {
            deflater.end();
        }
    }

    private static String writeSingleCoreZip(byte[] raw, Path targetFile) throws IOException {
        MessageDigest sha = newSha256();
        try (DigestOutputStream digestOut = new DigestOutputStream(
                new BufferedOutputStream(Files.newOutputStream(targetFile), IO_BUFFER_BYTES), sha);
             ZipOutputStream zip = new ZipOutputStream(digestOut)) {
            zip.setLevel(ZIP_LEVEL);
            zip.putNextEntry(new ZipEntry(ZIP_ENTRY));
            zip.write(raw);
            zip.closeEntry();
        }
        return toHex(sha.digest());
    }

    /** Writes a standard single-entry ZIP (DEFLATED, method 8) from pre-deflated chunks while computing SHA-256. */
    private static String writePreDeflatedZip(Path targetFile, List<byte[]> chunks,
                                              int compressedSize, int uncompressedSize, long crc) throws IOException {
        MessageDigest sha = newSha256();
        try (DigestOutputStream out = new DigestOutputStream(
                new BufferedOutputStream(Files.newOutputStream(targetFile), IO_BUFFER_BYTES), sha)) {
            ByteArrayOutputStream lh = new ByteArrayOutputStream(30 + ZIP_ENTRY_BYTES.length);
            putInt(lh, 0x04034b50); // local file header signature
            putShort(lh, 20);       // version needed to extract (2.0)
            putShort(lh, 0);        // general purpose bit flag
            putShort(lh, 8);        // compression method: DEFLATED
            putShort(lh, 0);        // last mod file time
            putShort(lh, 0);        // last mod file date
            putInt(lh, (int) crc);
            putInt(lh, compressedSize);
            putInt(lh, uncompressedSize);
            putShort(lh, ZIP_ENTRY_BYTES.length);
            putShort(lh, 0);        // extra field length
            lh.write(ZIP_ENTRY_BYTES);
            byte[] lhBytes = lh.toByteArray();
            out.write(lhBytes);

            for (byte[] chunk : chunks) {
                out.write(chunk);
            }

            int cdOffset = lhBytes.length + compressedSize;
            ByteArrayOutputStream cd = new ByteArrayOutputStream(46 + ZIP_ENTRY_BYTES.length);
            putInt(cd, 0x02014b50); // central file header signature
            putShort(cd, 20);       // version made by
            putShort(cd, 20);       // version needed to extract
            putShort(cd, 0);        // general purpose bit flag
            putShort(cd, 8);        // compression method: DEFLATED
            putShort(cd, 0);        // last mod file time
            putShort(cd, 0);        // last mod file date
            putInt(cd, (int) crc);
            putInt(cd, compressedSize);
            putInt(cd, uncompressedSize);
            putShort(cd, ZIP_ENTRY_BYTES.length);
            putShort(cd, 0);        // extra field length
            putShort(cd, 0);        // file comment length
            putShort(cd, 0);        // disk number start
            putShort(cd, 0);        // internal file attributes
            putInt(cd, 0);          // external file attributes
            putInt(cd, 0);          // relative offset of local header
            cd.write(ZIP_ENTRY_BYTES);
            byte[] cdBytes = cd.toByteArray();
            out.write(cdBytes);

            ByteArrayOutputStream eocd = new ByteArrayOutputStream(22);
            putInt(eocd, 0x06054b50); // end of central dir signature
            putShort(eocd, 0);        // number of this disk
            putShort(eocd, 0);        // disk where central directory starts
            putShort(eocd, 1);        // entries on this disk
            putShort(eocd, 1);        // total entries
            putInt(eocd, cdBytes.length);
            putInt(eocd, cdOffset);
            putShort(eocd, 0);        // comment length
            out.write(eocd.toByteArray());
        }
        return toHex(sha.digest());
    }

    private static void putShort(ByteArrayOutputStream out, int v) {
        out.write(v & 0xff);
        out.write((v >>> 8) & 0xff);
    }

    private static void putInt(ByteArrayOutputStream out, int v) {
        out.write(v & 0xff);
        out.write((v >>> 8) & 0xff);
        out.write((v >>> 16) & 0xff);
        out.write((v >>> 24) & 0xff);
    }

    private static MessageDigest newSha256() {
        try {
            return MessageDigest.getInstance("SHA-256");
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 not available", e);
        }
    }

    private static String toHex(byte[] hash) {
        char[] digits = "0123456789abcdef".toCharArray();
        char[] out = new char[hash.length * 2];
        for (int i = 0; i < hash.length; i++) {
            int b = hash[i] & 0xff;
            out[i * 2] = digits[b >>> 4];
            out[i * 2 + 1] = digits[b & 0x0f];
        }
        return new String(out);
    }

    private static void rethrowIoOrRuntime(Throwable cause) throws IOException {
        if (cause instanceof IOException io) throw io;
        if (cause instanceof RuntimeException rt) throw rt;
        if (cause instanceof Error err) throw err;
        throw new IOException("Portfolio serialization failed", cause);
    }

    private static Method saveFlagsAccessor() {
        try {
            Method m = Client.class.getDeclaredMethod("getSaveFlags");
            m.setAccessible(true);
            return m;
        } catch (ReflectiveOperationException | RuntimeException e) {
            log.warn("Client.getSaveFlags not accessible ({}); saving through ClientFactory.save at PP's level 9", e.toString());
            return null;
        }
    }

    private static ProtobufAccessor protobufAccessor() {
        try {
            Class<?> cls = Class.forName("name.abuchen.portfolio.model.ProtobufWriter");
            Constructor<?> ctor = cls.getDeclaredConstructor();
            ctor.setAccessible(true);
            Method save = cls.getMethod("save", Client.class, OutputStream.class);
            save.setAccessible(true);
            Method load = cls.getMethod("load", InputStream.class);
            load.setAccessible(true);
            return new ProtobufAccessor(ctor, save, load);
        } catch (ReflectiveOperationException | RuntimeException e) {
            log.warn("ProtobufWriter not accessible ({}); falling back to temp-file exportAs/load", e.toString());
            return null;
        }
    }
}
