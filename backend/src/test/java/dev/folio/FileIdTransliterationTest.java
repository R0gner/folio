package dev.folio;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import dev.folio.core.PortfolioClientAdapter;
import dev.folio.service.PortfolioRegistry;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/** #88: file ids transliterate non-ASCII letters, and state stored under the old id moves along once. */
class FileIdTransliterationTest {

    @TempDir
    Path dataDir;

    @Test
    void idsTransliterateAndStateMovesFromTheOldIdIdempotently() throws Exception {
        Path sample = TestApp.sampleFixture();
        Files.copy(sample, dataDir.resolve("PortfolioPerformance.xml"));
        Files.copy(sample, dataDir.resolve("Ölfeld-Ä.xml"));
        Files.copy(sample, dataDir.resolve("Café Müßig.xml"));
        // State the pre-#88 rule stored under "lfeld" and "caf-m-ig"
        Files.createDirectories(dataDir.resolve("audit"));
        Files.writeString(dataDir.resolve("audit/lfeld.jsonl"), "{}\n");
        Files.writeString(dataDir.resolve("audit/portfolioperformance.jsonl"), "{\"keep\":1}\n");
        Files.createDirectories(dataDir.resolve("backups/lfeld"));
        Files.writeString(dataDir.resolve("backups/lfeld/20260101T000000Z-abc.xml"), "x");
        Files.writeString(dataDir.resolve("caf-m-ig.accounting.md"), "# rules");
        Files.createDirectories(dataDir.resolve(".backups"));
        Files.writeString(dataDir.resolve(".backups/lfeld-2026-01-01.xml"), "x");

        for (int run = 0; run < 2; run++) {
            try (PortfolioRegistry registry = new PortfolioRegistry(dataDir, new PortfolioClientAdapter(), Map.of())) {
                registry.start();
                assertEquals(List.of("cafe-muessig", "oelfeld-ae", "portfolioperformance"),
                    registry.listFiles().stream().map(PortfolioRegistry.FileSummary::id).sorted().toList());
            }
            assertTrue(Files.exists(dataDir.resolve("audit/oelfeld-ae.jsonl")));
            assertFalse(Files.exists(dataDir.resolve("audit/lfeld.jsonl")));
            assertTrue(Files.exists(dataDir.resolve("backups/oelfeld-ae/20260101T000000Z-abc.xml")));
            assertTrue(Files.exists(dataDir.resolve(".backups/oelfeld-ae-2026-01-01.xml")));
            assertEquals("# rules", Files.readString(dataDir.resolve("cafe-muessig.accounting.md")));
            assertEquals("{\"keep\":1}\n", Files.readString(dataDir.resolve("audit/portfolioperformance.jsonl")));
        }
    }
}
