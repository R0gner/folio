package dev.folio.core;

import static org.junit.jupiter.api.Assertions.*;

import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.EnumSet;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.ClientFactory;
import name.abuchen.portfolio.model.SaveFlag;
import org.eclipse.core.runtime.NullProgressMonitor;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/** Folio writes PP's compressed binary format itself (faster deflate level); PP must read it back unchanged. */
class CompressedBinarySaveTest {

    @TempDir
    Path dir;

    private final PortfolioClientAdapter adapter = new PortfolioClientAdapter();

    private Client loadCompressedSample() throws Exception {
        Path xml = Path.of(System.getProperty("folio.fixtures.dir", "../fixtures"), "sample.xml");
        Path ppFile = dir.resolve("pp.portfolio");
        adapter.saveNew(adapter.load(xml, null), ppFile, false);
        return adapter.load(ppFile, null);
    }

    private byte[] uncompressedBinary(Client client, String name) throws Exception {
        Path raw = dir.resolve(name);
        ClientFactory.exportAs(client, raw.toFile(), null, EnumSet.of(SaveFlag.BINARY));
        return Files.readAllBytes(raw);
    }

    @Test
    void writesPpZipContainerThatPpLoadsToTheSameContent() throws Exception {
        Client client = loadCompressedSample();
        assertTrue(PpBinaryZipWriter.isCompressedBinary(client));

        Path folioFile = dir.resolve("folio.portfolio");
        adapter.save(client, folioFile, null);

        try (ZipFile zip = new ZipFile(folioFile.toFile())) {
            assertEquals(1, zip.size());
            ZipEntry entry = zip.getEntry("data.portfolio");
            assertNotNull(entry, "PP picks its protobuf reader by this entry name");
            assertEquals(ZipEntry.DEFLATED, entry.getMethod());
            try (InputStream in = zip.getInputStream(entry)) {
                assertArrayEquals(uncompressedBinary(client, "expected.bin"), in.readAllBytes());
            }
        }

        // PP's own load -> save is not byte-stable, so compare against a file PP core itself wrote (level 9).
        Path ppFile = dir.resolve("pp-native.portfolio");
        ClientFactory.exportAs(client, ppFile.toFile(), null, EnumSet.of(SaveFlag.BINARY, SaveFlag.COMPRESSED));
        Client fromPp = ClientFactory.load(ppFile.toFile(), null, new NullProgressMonitor());
        Client reloaded = ClientFactory.load(folioFile.toFile(), null, new NullProgressMonitor());
        assertArrayEquals(uncompressedBinary(fromPp, "a.bin"), uncompressedBinary(reloaded, "b.bin"));
        assertTrue(PpBinaryZipWriter.isCompressedBinary(reloaded), "PP detects the file as compressed binary");
        try (var files = Files.list(dir)) {
            assertTrue(files.noneMatch(p -> p.getFileName().toString().endsWith(".portfolio.bin")), "temp file removed");
        }
    }

    @Test
    void keepsTheClientsSaveFormatForLaterSaves() throws Exception {
        Client client = loadCompressedSample();
        adapter.save(client, dir.resolve("first.portfolio"), null);
        assertTrue(PpBinaryZipWriter.isCompressedBinary(client));
    }

    @Test
    void xmlFilesStayXml() throws Exception {
        Path xml = dir.resolve("copy.xml");
        Files.copy(Path.of(System.getProperty("folio.fixtures.dir", "../fixtures"), "sample.xml"), xml);
        Client client = adapter.load(xml, null);
        assertFalse(PpBinaryZipWriter.isCompressedBinary(client));
        Path out = dir.resolve("out.xml");
        adapter.save(client, out, null);
        assertEquals('<', (char) Files.readAllBytes(out)[0]);
    }
}
