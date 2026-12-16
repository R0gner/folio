package dev.folio.core;

import static org.junit.jupiter.api.Assertions.*;

import dev.folio.service.PersistenceService;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.EnumSet;
import java.util.List;
import java.util.Random;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;
import java.util.zip.ZipInputStream;
import java.util.zip.ZipOutputStream;
import name.abuchen.portfolio.model.Account;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.ClientFactory;
import name.abuchen.portfolio.model.Portfolio;
import name.abuchen.portfolio.model.SaveFlag;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.model.SecurityPrice;
import org.eclipse.core.runtime.NullProgressMonitor;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/** Folio writes PP's compressed binary format itself (multi-core level 4); PP must read it back unchanged. */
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

    private Client buildLargeCompressedClient(int numSecurities, int daysPerSecurity) throws Exception {
        Client c = new Client();
        c.setBaseCurrency("EUR");
        Account acc = new Account("Cash");
        acc.setCurrencyCode("EUR");
        c.addAccount(acc);
        Portfolio pf = new Portfolio("Depot");
        pf.setReferenceAccount(acc);
        c.addPortfolio(pf);

        Random rnd = new Random(1337);
        LocalDate start = LocalDate.of(2015, 1, 2);
        for (int i = 0; i < numSecurities; i++) {
            Security s = new Security("Bench Equity " + i, "EUR");
            s.setIsin(String.format("US%09d%d", i + 10000, i % 10));
            long price = 100_0000_0000L;
            LocalDate d = start;
            for (int j = 0; j < daysPerSecurity; j++) {
                d = d.plusDays(1);
                price = Math.max(1_0000_0000L, price + (rnd.nextInt(401) - 200) * 100_0000L);
                s.addPrice(new SecurityPrice(d, price));
            }
            c.addSecurity(s);
        }
        Path seed = dir.resolve("seed-" + numSecurities + "-" + daysPerSecurity + ".portfolio");
        adapter.saveNew(c, seed, false);
        return adapter.load(seed, null);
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
        String writtenSha = adapter.save(client, folioFile, null);
        assertNotNull(writtenSha);
        assertEquals(PersistenceService.computeSha256(folioFile), writtenSha, "streaming SHA-256 matches file bytes");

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
            assertTrue(files.noneMatch(p -> p.getFileName().toString().endsWith(".portfolio.bin")), "no temp .bin file left");
        }
    }

    @Test
    void parallelMultiBlockSaveRoundTripsIdenticallyThroughPpCore() throws Exception {
        // 50 securities x 1,500 prices -> ~900 KB raw protobuf, exceeding PARALLEL_THRESHOLD_BYTES (512 KB).
        Client client = buildLargeCompressedClient(50, 1500);
        assertTrue(PpBinaryZipWriter.isCompressedBinary(client));
        byte[] expectedRaw = uncompressedBinary(client, "large-expected.bin");
        assertTrue(expectedRaw.length >= PpBinaryZipWriter.PARALLEL_THRESHOLD_BYTES,
            "raw protobuf (" + expectedRaw.length + " B) must exercise parallel multi-block path");

        Path folioFile = dir.resolve("large-parallel.portfolio");
        String writtenSha = adapter.save(client, folioFile, null);
        assertNotNull(writtenSha);
        assertEquals(PersistenceService.computeSha256(folioFile), writtenSha, "parallel streaming SHA-256 matches disk");

        // Readable via both ZipFile (central directory) and ZipInputStream (local header, as PP Core uses).
        try (ZipFile zip = new ZipFile(folioFile.toFile())) {
            assertEquals(1, zip.size());
            ZipEntry entry = zip.getEntry("data.portfolio");
            assertNotNull(entry);
            assertEquals(ZipEntry.DEFLATED, entry.getMethod());
            try (InputStream in = zip.getInputStream(entry)) {
                assertArrayEquals(expectedRaw, in.readAllBytes());
            }
        }
        try (ZipInputStream zis = new ZipInputStream(Files.newInputStream(folioFile))) {
            ZipEntry entry = zis.getNextEntry();
            assertNotNull(entry);
            assertEquals("data.portfolio", entry.getName());
            assertArrayEquals(expectedRaw, zis.readAllBytes());
            assertNull(zis.getNextEntry());
        }

        // Unmodified PP Core reloads it cleanly with all data and save flags intact.
        Client reloaded = ClientFactory.load(folioFile.toFile(), null, new NullProgressMonitor());
        assertEquals(50, reloaded.getSecurities().size());
        assertEquals(1500, reloaded.getSecurities().get(0).getPrices().size());
        assertTrue(PpBinaryZipWriter.isCompressedBinary(reloaded));
    }

    @Test
    void parallelZipHandlesExactBlockBoundariesAndMixedEntropy() throws Exception {
        int blockSize = 64 * 1024;
        int[] sizes = { blockSize - 1, blockSize, blockSize + 1, blockSize * 3 + 7 };
        Random rnd = new Random(99);
        for (int size : sizes) {
            byte[] payload = new byte[size];
            // Mix compressible structured runs and incompressible random bytes across block boundaries.
            for (int i = 0; i < size; i++) {
                payload[i] = (i % 512 < 384) ? (byte) (i % 29) : (byte) rnd.nextInt(256);
            }
            Path out = dir.resolve("boundary-" + size + ".portfolio");
            String writtenSha = PpBinaryZipWriter.writeRaw(payload, out, 1, blockSize);
            assertEquals(PersistenceService.computeSha256(out), writtenSha);

            try (ZipFile zip = new ZipFile(out.toFile())) {
                ZipEntry e = zip.getEntry("data.portfolio");
                assertNotNull(e);
                try (InputStream in = zip.getInputStream(e)) {
                    assertArrayEquals(payload, in.readAllBytes(), "ZipFile mismatch for size=" + size);
                }
            }
            try (ZipInputStream zis = new ZipInputStream(Files.newInputStream(out))) {
                assertNotNull(zis.getNextEntry());
                assertArrayEquals(payload, zis.readAllBytes(), "ZipInputStream mismatch for size=" + size);
            }
        }
    }

    @Test
    void tryLoadCompressedBinaryParsesInMemoryAndReturnsNullForXmlAndEncrypted() throws Exception {
        // 1. Compressed binary (in-memory path)
        Client sample = loadCompressedSample();
        Path binFile = dir.resolve("mem-load.portfolio");
        adapter.save(sample, binFile, null);
        Client fromDisk = adapter.load(binFile, null);
        Client fromBytes = adapter.tryLoadCompressedBinary(Files.readAllBytes(binFile));
        assertNotNull(fromBytes);
        assertTrue(PpBinaryZipWriter.isCompressedBinary(fromBytes));
        assertArrayEquals(uncompressedBinary(fromDisk, "m1.bin"), uncompressedBinary(fromBytes, "m2.bin"));

        // 2. XML returns null so caller falls back to ClientFactory.load
        Path xmlSrc = Path.of(System.getProperty("folio.fixtures.dir", "../fixtures"), "sample.xml");
        assertNull(adapter.tryLoadCompressedBinary(Files.readAllBytes(xmlSrc)));

        // 3. Encrypted binary returns null so caller falls back to ClientFactory.load
        Path encFile = dir.resolve("secret.portfolio");
        char[] pw = "test-secret".toCharArray();
        adapter.save(sample, encFile, pw);
        assertNull(adapter.tryLoadCompressedBinary(Files.readAllBytes(encFile)));

        // 4. Corrupt compressed binary throws IOException (never silently ignored)
        ByteArrayOutputStream corrupt = new ByteArrayOutputStream();
        try (ZipOutputStream zos = new ZipOutputStream(corrupt)) {
            zos.putNextEntry(new ZipEntry("data.portfolio"));
            zos.write("not-a-valid-pp-protobuf".getBytes(java.nio.charset.StandardCharsets.UTF_8));
            zos.closeEntry();
        }
        assertThrows(IOException.class,
            () -> adapter.tryLoadCompressedBinary(corrupt.toByteArray()));
    }

    @Test
    void concurrentParallelSavesAreIndependentAndValid() throws Exception {
        Client base = buildLargeCompressedClient(40, 1500);
        ExecutorService callers = Executors.newFixedThreadPool(4);
        try {
            List<Future<Path>> futures = new ArrayList<>();
            for (int i = 0; i < 4; i++) {
                final int idx = i;
                Callable<Path> task = () -> {
                    Path out = dir.resolve("concurrent-" + idx + ".portfolio");
                    String sha = adapter.save(base, out, null);
                    assertEquals(PersistenceService.computeSha256(out), sha);
                    return out;
                };
                futures.add(callers.submit(task));
            }
            for (Future<Path> f : futures) {
                Client loaded = ClientFactory.load(f.get().toFile(), null, new NullProgressMonitor());
                assertEquals(40, loaded.getSecurities().size());
                assertTrue(PpBinaryZipWriter.isCompressedBinary(loaded));
            }
        } finally {
            callers.shutdownNow();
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
        assertNull(adapter.save(client, out, null));
        assertEquals('<', (char) Files.readAllBytes(out)[0]);
    }
}
