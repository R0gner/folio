package dev.folio;

import dev.folio.core.PortfolioClientAdapter;
import dev.folio.core.PortfolioWriteAdapter;
import dev.folio.core.model.ChangeModels.ChangeRequest;
import dev.folio.core.model.ChangeModels.ChangesetRequest;
import dev.folio.core.model.ChangeModels.ChangesetResponse;
import dev.folio.fixtures.Presets;
import dev.folio.service.AccountingRulesService;
import dev.folio.service.AuditLogService;
import dev.folio.service.CalculationService;
import dev.folio.service.FolioConfig;
import dev.folio.service.PersistenceService;
import dev.folio.service.PortfolioRegistry;
import dev.folio.service.WriteService;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.stream.Stream;
import name.abuchen.portfolio.model.Client;

/**
 * The write stack of a running Folio (registry, executor, snapshots, atomic saves, restore) on a temp folder
 * holding one portfolio file, without HTTP or file watcher, so a property test can run hundreds of writes.
 */
final class WriteHarness implements AutoCloseable {

    static final String FILE_ID = "p";
    private static final Map<String, byte[]> PRESET_XML = new ConcurrentHashMap<>();

    final PortfolioClientAdapter adapter = new PortfolioClientAdapter();
    final Path dir;
    final Path file;
    final PortfolioRegistry registry;
    final WriteService writes;

    private WriteHarness(Path dir) throws IOException {
        this.dir = dir;
        this.file = dir.resolve(FILE_ID + ".xml");
        FolioConfig config = new FolioConfig(
            0, dir, null, "none", null, Set.of(), Map.of(), false, 7, false, 22, false, 20);
        registry = new PortfolioRegistry(dir, adapter, Map.of());
        registry.scanDirectory();
        PersistenceService persistence = new PersistenceService(adapter, false, 7, 20);
        writes = new WriteService(config, registry, adapter, new PortfolioWriteAdapter(), persistence,
            new CalculationService(registry, adapter), new AuditLogService(dir), new AccountingRulesService(dir));
    }

    /** A fresh folder with {@code xml} as its only portfolio file. */
    static WriteHarness of(byte[] xml) throws IOException {
        Path dir = Files.createTempDirectory("folio-prop-");
        Files.write(dir.resolve(FILE_ID + ".xml"), xml);
        return new WriteHarness(dir);
    }

    /** The XML file PP writes for a fixtures preset (default seed and as-of date), built once per JVM. */
    static byte[] presetXml(String preset) {
        return PRESET_XML.computeIfAbsent(preset, name -> {
            try {
                Path tmp = Files.createTempFile("folio-preset-", ".xml");
                Client client = Presets.find(name).orElseThrow()
                    .build(Presets.DEFAULT_SEED, Presets.DEFAULT_AS_OF, 1);
                new PortfolioClientAdapter().saveNew(client, tmp, true);
                byte[] bytes = Files.readAllBytes(tmp);
                Files.delete(tmp);
                return bytes;
            } catch (IOException e) {
                throw new UncheckedIOException(e);
            }
        });
    }

    ChangesetResponse apply(List<ChangeRequest> changes) throws IOException {
        return writes.executor().applyChangeset(FILE_ID, new ChangesetRequest(false, "property-test", changes),
            null, "property-test");
    }

    Client live() {
        return registry.require(FILE_ID).client();
    }

    long revision() {
        return registry.require(FILE_ID).revision();
    }

    byte[] diskBytes() throws IOException {
        return Files.readAllBytes(file);
    }

    int backupCount() throws IOException {
        return writes.listBackups(FILE_ID).size();
    }

    /** PP's XML serialization of {@code client}: equal strings mean equal files. */
    String xmlOf(Client client) throws IOException {
        Path tmp = dir.resolve("fingerprint.xml");
        adapter.saveNew(client, tmp, true);
        try {
            return Files.readString(tmp, StandardCharsets.UTF_8);
        } finally {
            Files.delete(tmp);
        }
    }

    Client reloadFromDisk() throws IOException {
        return adapter.load(file, null);
    }

    @Override
    public void close() throws IOException {
        registry.close();
        try (Stream<Path> paths = Files.walk(dir)) {
            for (Path p : paths.sorted(Comparator.reverseOrder()).toList()) Files.deleteIfExists(p);
        }
    }
}
