package dev.folio.core;

import java.io.BufferedOutputStream;
import java.io.IOException;
import java.lang.reflect.Method;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.EnumSet;
import java.util.Set;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.ClientFactory;
import name.abuchen.portfolio.model.SaveFlag;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * Writes Portfolio Performance's compressed binary format (ADR 0004). PP core zips its protobuf serialization at
 * deflate level 9, which takes ~90% of a save and is not smaller than level 4 on this data. The file layout stays
 * exactly PP's: one ZIP entry {@code data.portfolio} holding PP's own uncompressed binary serialization. PP reads
 * any deflate level, so the result is a regular PP file. Only writes the temp file it is given.
 */
public final class PpBinaryZipWriter {

    private static final Logger log = LoggerFactory.getLogger(PpBinaryZipWriter.class);

    static final int ZIP_LEVEL = 4;
    private static final String ZIP_ENTRY = "data.portfolio";
    private static final Method GET_SAVE_FLAGS = saveFlagsAccessor();

    private PpBinaryZipWriter() {}

    /** True when PP would save this client as compressed binary ({@code Client.getSaveFlags()} is package-private). */
    @SuppressWarnings("unchecked")
    static boolean isCompressedBinary(Client client) {
        if (GET_SAVE_FLAGS == null) return false;
        try {
            Set<SaveFlag> flags = (Set<SaveFlag>) GET_SAVE_FLAGS.invoke(client);
            return EnumSet.of(SaveFlag.BINARY, SaveFlag.COMPRESSED).equals(flags);
        } catch (ReflectiveOperationException | RuntimeException e) {
            return false;
        }
    }

    /** Same content as {@code ClientFactory.save} for a compressed binary client; the client's save flags stay as they are. */
    static void write(Client client, Path targetFile) throws IOException {
        Path raw = targetFile.resolveSibling(targetFile.getFileName() + ".bin");
        try {
            ClientFactory.exportAs(client, raw.toFile(), null, EnumSet.of(SaveFlag.BINARY));
            try (ZipOutputStream zip = new ZipOutputStream(
                    new BufferedOutputStream(Files.newOutputStream(targetFile), 1 << 16))) {
                zip.setLevel(ZIP_LEVEL);
                zip.putNextEntry(new ZipEntry(ZIP_ENTRY));
                Files.copy(raw, zip);
                zip.closeEntry();
            }
        } finally {
            Files.deleteIfExists(raw);
        }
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
}
