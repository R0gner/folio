package dev.folio;

import static org.junit.jupiter.api.Assertions.*;

import dev.folio.core.PortfolioClientAdapter;
import dev.folio.core.model.CoreModels.AccountsSummary;
import dev.folio.core.model.CoreModels.OverviewReport;
import dev.folio.service.CalculationService;
import dev.folio.service.ManagedPortfolio;
import dev.folio.service.PersistenceService;
import dev.folio.service.PortfolioRegistry;
import dev.folio.service.ServiceExceptions.OptimisticLockConflictException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;
import name.abuchen.portfolio.model.AccountTransaction;
import name.abuchen.portfolio.model.Client;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

class PersistenceAndConcurrencyTest {

    @TempDir
    Path tempDir;

    private Path copySampleTo(Path dir, String name) throws Exception {
        Path source = Path.of(System.getProperty("folio.fixtures.dir", "../fixtures"), "sample.xml");
        Path dest = dir.resolve(name);
        Files.copy(source, dest);
        return dest;
    }

    @Test
    void atomicSaveCreatesBackupBumpsRevisionAndCleansTmp() throws Exception {
        Path file = copySampleTo(tempDir, "sample.xml");
        PortfolioClientAdapter adapter = new PortfolioClientAdapter();
        PersistenceService persistence = new PersistenceService(adapter, true, 7);

        try (PortfolioRegistry registry = new PortfolioRegistry(tempDir, adapter, Map.of())) {
            registry.start();
            assertEquals(1, registry.count());

            long revBefore = registry.require("sample").revision();
            registry.writeLocked("sample", managed -> {
                persistence.saveAtomically(managed);
                return null;
            });

            ManagedPortfolio managed = registry.require("sample");
            assertEquals(revBefore + 1, managed.revision());
            assertFalse(Files.exists(tempDir.resolve(".sample.xml.folio.tmp")), "Temp file must be cleaned up");
            assertTrue(Files.isDirectory(tempDir.resolve(".backups")), "Daily backup directory must exist");
            try (var backups = Files.list(tempDir.resolve(".backups"))) {
                assertTrue(backups.findAny().isPresent(), "Daily backup file must be created");
            }
            // Verify saved file reloads cleanly
            assertNotNull(adapter.load(file, null));
        }
    }

    @Test
    void optimisticGuardRefusesToOverwriteExternallyModifiedFile() throws Exception {
        Path file = copySampleTo(tempDir, "guard.xml");
        PortfolioClientAdapter adapter = new PortfolioClientAdapter();
        PersistenceService persistence = new PersistenceService(adapter, false, 7);

        // Use scanDirectory without watcher so we deterministically test the optimistic guard
        PortfolioRegistry registry = new PortfolioRegistry(tempDir, adapter, Map.of());
        registry.scanDirectory();

        // Simulate external desktop edit (append comment to XML)
        String original = Files.readString(file);
        String externallyModified = original + "\n<!-- external desktop edit -->\n";
        Files.writeString(file, externallyModified);

        assertThrows(OptimisticLockConflictException.class, () ->
            registry.writeLocked("guard", managed -> {
                persistence.saveAtomically(managed);
                return null;
            }));

        // Verify external edit was NOT clobbered
        assertTrue(Files.readString(file).contains("external desktop edit"));
        registry.close();
    }

    @Test
    void revertedExternalEditDoesNotBlockLaterWrites() throws Exception {
        Path file = copySampleTo(tempDir, "revert.xml");
        PortfolioClientAdapter adapter = new PortfolioClientAdapter();
        PersistenceService persistence = new PersistenceService(adapter, false, 7);
        PortfolioRegistry registry = new PortfolioRegistry(tempDir, adapter, Map.of());
        registry.scanDirectory();
        long revBefore = registry.require("revert").revision();

        // An external edit reverted before its reload ran: same bytes as loaded, newer mtime.
        Files.writeString(file, Files.readString(file));
        Files.setLastModifiedTime(file, java.nio.file.attribute.FileTime.fromMillis(System.currentTimeMillis() + 5_000));
        registry.loadOrReloadFile(file);

        assertEquals(revBefore, registry.require("revert").revision(), "Unchanged content must not reload");
        registry.writeLocked("revert", managed -> {
            persistence.saveAtomically(managed);
            return null;
        });
        assertEquals(revBefore + 1, registry.require("revert").revision());
        registry.close();
    }

    @Test
    void fileWatcherAutoReloadsExternalChanges() throws Exception {
        Path file = copySampleTo(tempDir, "watched.xml");
        PortfolioClientAdapter adapter = new PortfolioClientAdapter();

        try (PortfolioRegistry registry = new PortfolioRegistry(tempDir, adapter, Map.of())) {
            registry.start();
            long initialRev = registry.require("watched").revision();

            // Write a valid modified copy externally
            String content = Files.readString(file) + "\n<!-- watched update -->\n";
            Files.writeString(file, content);

            // Wait up to 4 seconds for debounced WatchService reload
            assertTrue(Poll.until(() -> registry.require("watched").revision() > initialRev, Duration.ofSeconds(4)),
                "Watcher should have reloaded external change and bumped revision");
        }
    }

    @Test
    void aFileReplacedFromOutsideShowsItsOwnNumbersAtOnce() throws Exception {
        PortfolioClientAdapter adapter = new PortfolioClientAdapter();
        Path other = copySampleTo(tempDir, "other.xml.new");
        Client changed = adapter.load(other, null);
        changed.getAccounts().get(0).addTransaction(new AccountTransaction(LocalDateTime.of(2024, 1, 2, 0, 0),
            changed.getAccounts().get(0).getCurrencyCode(), 1_000_000_00L, null, AccountTransaction.Type.DEPOSIT));
        Path file = copySampleTo(tempDir, "replaced.xml");

        try (PortfolioRegistry registry = new PortfolioRegistry(tempDir, adapter, Map.of())) {
            registry.start();
            CalculationService calc = new CalculationService(registry, adapter);
            double before = calc.getOverview("replaced", null, null, null, null).kpis().totalValue();
            long revision = registry.require("replaced").revision();

            Files.delete(file);
            assertTrue(Poll.until(() -> registry.count() == 0, Duration.ofSeconds(4)), "the deleted file must disappear");
            adapter.save(changed, other, null);
            Files.move(other, file);
            assertTrue(Poll.until(() -> registry.count() == 1, Duration.ofSeconds(4)), "the new file must appear");

            assertEquals(before + 1_000_000, calc.getOverview("replaced", null, null, null, null).kpis().totalValue(), 0.01);
            assertTrue(registry.require("replaced").revision() > revision, "clients compare revisions to notice a change");
        }
    }

    @Test
    void concurrentReadersAndWriterRespectReadWriteLock() throws Exception {
        copySampleTo(tempDir, "concurrent.xml");
        PortfolioClientAdapter adapter = new PortfolioClientAdapter();
        PersistenceService persistence = new PersistenceService(adapter, false, 7);

        try (PortfolioRegistry registry = new PortfolioRegistry(tempDir, adapter, Map.of())) {
            registry.start();
            CalculationService calc = new CalculationService(registry, adapter);

            try (ExecutorService pool = Executors.newVirtualThreadPerTaskExecutor()) {
                List<Callable<Boolean>> tasks = new ArrayList<>();
                for (int i = 0; i < 12; i++) {
                    tasks.add(() -> {
                        OverviewReport r = calc.getOverview("concurrent", "all", null, null, null);
                        return r.kpis().totalValue() > 0;
                    });
                }
                tasks.add(() -> {
                    registry.writeLocked("concurrent", managed -> {
                        persistence.saveAtomically(managed);
                        return null;
                    });
                    return true;
                });

                List<Future<Boolean>> results = pool.invokeAll(tasks);
                for (Future<Boolean> f : results) {
                    assertTrue(f.get());
                }
            }
        }
    }

    /** An FX update landing while a report is computed must not leave that report cached. */
    @Test
    void reportComputedAcrossAnInvalidationIsNotCached() throws Exception {
        copySampleTo(tempDir, "sample.xml");
        AtomicInteger computations = new AtomicInteger();
        AtomicReference<CalculationService> calcRef = new AtomicReference<>();
        PortfolioClientAdapter adapter = new PortfolioClientAdapter() {
            @Override
            public AccountsSummary computeAccounts(String fileId, Client client, LocalDate asOf, String currency) {
                if (computations.incrementAndGet() == 1) calcRef.get().invalidateAll();
                return super.computeAccounts(fileId, client, asOf, currency);
            }
        };
        try (PortfolioRegistry registry = new PortfolioRegistry(tempDir, adapter, Map.of())) {
            registry.start();
            CalculationService calc = new CalculationService(registry, adapter);
            calcRef.set(calc);

            calc.getAccounts("sample", null, null);
            calc.getAccounts("sample", null, null);
            calc.getAccounts("sample", null, null);
            assertEquals(2, computations.get(), "stale first result recomputed once, then served from cache");
        }
    }
}
