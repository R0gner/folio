package dev.folio;

import static org.junit.jupiter.api.Assertions.*;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import dev.folio.api.FolioServer;
import dev.folio.core.PortfolioClientAdapter;
import dev.folio.core.PortfolioWriteAdapter;
import dev.folio.service.AccountingRulesService;
import dev.folio.service.AuditLogService;
import dev.folio.service.CalculationService;
import dev.folio.service.FolioConfig;
import dev.folio.service.ManagedPortfolio;
import dev.folio.service.PersistenceService;
import dev.folio.service.PortfolioRegistry;
import dev.folio.service.QuoteUpdateService;
import dev.folio.service.ServiceExceptions.InvalidQueryException;
import dev.folio.service.ServiceExceptions.OptimisticLockConflictException;
import dev.folio.service.ServiceExceptions.ReadOnlyException;
import dev.folio.service.ServiceExceptions.ServiceUnavailableException;
import dev.folio.service.WriteService;
import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Map;
import java.util.Set;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/**
 * Targeted regression tests for all @opus-auditor v0.2.0 persistence, security,
 * PP math, idempotency, and reconciliation audit findings.
 */
class AuditRegressionTest {

    private static final ObjectMapper JSON = new ObjectMapper();

    @TempDir
    Path tempDir;

    private Path copySample(String name) throws Exception {
        Path source = Path.of(System.getProperty("folio.fixtures.dir", "../fixtures"), "sample.xml");
        Path dest = tempDir.resolve(name);
        Files.copy(source, dest);
        return dest;
    }

    @Test
    void audit1And3And6_postMoveHashFromTmpAndGuardRecheckAndMissingFile409() throws Exception {
        Path file = copySample("guard.xml");
        PortfolioClientAdapter adapter = new PortfolioClientAdapter();
        PersistenceService persistence = new PersistenceService(adapter, false, 7, 5);

        PortfolioRegistry registry = new PortfolioRegistry(tempDir, adapter, Map.of());
        registry.scanDirectory();

        // Fix #6: Externally deleted target file must throw 409 OptimisticLockConflictException (never resurrect)
        Files.delete(file);
        assertThrows(OptimisticLockConflictException.class, () ->
            registry.writeLocked("guard", managed -> {
                persistence.saveAtomically(managed, false);
                return null;
            }));
        assertFalse(Files.exists(file), "Externally deleted file must NOT be resurrected");

        // Test Fix #1 + #3 on a fresh file: external edit landing DURING adapter.save (between initial check and rename)
        Path file2 = copySample("guard2.xml");
        registry.loadOrReloadFile(file2);
        PortfolioClientAdapter sabotagedAdapter = new PortfolioClientAdapter() {
            @Override
            public String save(name.abuchen.portfolio.model.Client client, Path targetFile, char[] password) throws IOException {
                String sha = super.save(client, targetFile, password);
                // Simulate external PP Desktop edit landing on the live file right before atomic rename!
                String content = Files.readString(file2) + "\n<!-- mid-save desktop edit -->\n";
                Files.writeString(file2, content);
                return sha;
            }
        };
        PersistenceService guardedPersistence = new PersistenceService(sabotagedAdapter, false, 7, 5);

        assertThrows(OptimisticLockConflictException.class, () ->
            registry.writeLocked("guard2", managed -> {
                guardedPersistence.saveAtomically(managed, false);
                return null;
            }));
        assertTrue(Files.readString(file2).contains("mid-save desktop edit"),
            "Mid-save external edit must NOT be clobbered by rename");
        registry.close();
    }

    @Test
    void audit2b_failedSaveRollsBackFromSnapshotAndPoisonsIfRollbackFails() throws Exception {
        Path file = copySample("rollback.xml");
        PortfolioClientAdapter baseAdapter = new PortfolioClientAdapter();
        PortfolioWriteAdapter writeAdapter = new PortfolioWriteAdapter();

        // Adapter that fails on save so we test snapshot rollback (no ghost mutations)
        PortfolioClientAdapter failingSaveAdapter = new PortfolioClientAdapter() {
            @Override
            public String save(name.abuchen.portfolio.model.Client client, Path targetFile, char[] password) throws IOException {
                throw new IOException("Simulated disk full during save");
            }
        };
        PersistenceService failingPersistence = new PersistenceService(failingSaveAdapter, false, 7, 5);
        PortfolioRegistry registry = new PortfolioRegistry(tempDir, baseAdapter, Map.of());
        registry.scanDirectory();

        int originalSecCount = registry.require("rollback").client().getSecurities().size();
        FolioConfig cfg = new FolioConfig(0, tempDir, null, "none", null, Set.of(), Map.of(), false, 7, false, 22);
        WriteService ws = new WriteService(
            cfg, registry, baseAdapter, writeAdapter, failingPersistence,
            new CalculationService(registry, baseAdapter),
            new AuditLogService(tempDir), new AccountingRulesService(tempDir));

        assertThrows(IOException.class, () -> ws.createInstrument("rollback",
            new dev.folio.core.ops.InstrumentOps.CreateInput(
                "Ghost ETF", "IE00GHOST0001", null, "GHST", "EUR", null, null, "MANUAL", null, null, null, null, null, false),
            "test"));

        // Verify live Client was rolled back from snapshot — zero ghost instrument in memory!
        assertEquals(originalSecCount, registry.require("rollback").client().getSecurities().size(),
            "Failed save must roll back in-memory Client cleanly with zero ghost mutations");
        assertFalse(registry.require("rollback").isPoisoned());

        // Now test poisoning when snapshot rollback ALSO fails (corrupted/unreadable snapshot)
        // Only snapshot loads fail: the changeset preview loads its working copy from outside backups/.
        PortfolioClientAdapter failingLoadAdapter = new PortfolioClientAdapter() {
            @Override
            public name.abuchen.portfolio.model.Client load(Path path, char[] password) throws IOException {
                if (path.startsWith(tempDir.resolve("backups"))) {
                    throw new IOException("Simulated corrupted snapshot during rollback");
                }
                return super.load(path, password);
            }
        };
        WriteService poisoningWs = new WriteService(
            cfg, registry, failingLoadAdapter, writeAdapter, failingPersistence,
            new CalculationService(registry, baseAdapter),
            new AuditLogService(tempDir), new AccountingRulesService(tempDir));

        assertThrows(IOException.class, () -> poisoningWs.createInstrument("rollback",
            new dev.folio.core.ops.InstrumentOps.CreateInput(
                "Poison ETF", "IE00POIS0001", null, "POIS", "EUR", null, null, "MANUAL", null, null, null, null, null, false),
            "test"));

        assertTrue(registry.require("rollback").isPoisoned(), "Unrecoverable rollback failure must poison portfolio");
        assertThrows(ServiceUnavailableException.class, () -> registry.readLocked("rollback", ManagedPortfolio::fileId));
        registry.close();
    }

    @Test
    void audit4And10_restoreOldestBackupWorksWithKeepOneAndRejectsSymlinks() throws Exception {
        copySample("keep1.xml");
        PortfolioClientAdapter adapter = new PortfolioClientAdapter();
        // writeBackupKeep = 1 (worst-case for Fix #4!)
        PersistenceService persistence = new PersistenceService(adapter, false, 7, 1);
        PortfolioRegistry registry = new PortfolioRegistry(tempDir, adapter, Map.of());
        registry.scanDirectory();

        String onlyBackupId = registry.writeLocked("keep1", persistence::createPreWriteSnapshot);
        assertEquals(1, persistence.listBackups(tempDir, "keep1").size());

        // Fix #4: Restoring the oldest (and only!) backup when keep=1 must succeed, NOT throw NoSuchFileException
        PersistenceService.RestoreResult res = registry.writeLocked("keep1",
            managed -> persistence.restoreBackup(managed, onlyBackupId));
        assertEquals(onlyBackupId, res.restoredBackupId());
        assertNotNull(res.preRestoreBackupId());

        // Fix #10: Symlink inside backups dir must be rejected
        Path backupDir = PersistenceService.snapshotDirFor(tempDir, "keep1");
        Path symlink = backupDir.resolve("evil-link.xml");
        Files.createSymbolicLink(symlink, tempDir.resolve("keep1.xml"));
        assertThrows(InvalidQueryException.class, () -> persistence.resolveBackupPath(tempDir, "keep1", "evil-link.xml"));
        registry.close();
    }

    @Test
    void audit8_quoteUpdateServiceEnforcesReadOnlyAndNoScheduler() throws Exception {
        copySample("ro.xml");
        PortfolioClientAdapter adapter = new PortfolioClientAdapter();
        PersistenceService persistence = new PersistenceService(adapter, false, 7, 5);
        PortfolioRegistry registry = new PortfolioRegistry(tempDir, adapter, Map.of());
        registry.scanDirectory();

        try (QuoteUpdateService quotes = new QuoteUpdateService(registry, adapter, persistence, true, 22, true)) {
            quotes.startScheduler(); // must be a no-op when readOnly=true
            assertThrows(ReadOnlyException.class, () -> quotes.refreshFile("ro"));
        }
        registry.close();
    }

    @Test
    void audit9And11And12And13And16And17And19_httpSecurityPpMathAndReconcile() throws Exception {
        copySample("sample.xml");
        FolioConfig config = new FolioConfig(
            0, tempDir, null, "none", null, Set.of(), Map.of(), false, 7, false, 22, false, 20);
        PortfolioClientAdapter readAdapter = new PortfolioClientAdapter();
        PortfolioWriteAdapter writeAdapter = new PortfolioWriteAdapter();
        PersistenceService persistence = new PersistenceService(readAdapter, false, 7, 20);

        try (PortfolioRegistry registry = new PortfolioRegistry(tempDir, readAdapter, Map.of());
             QuoteUpdateService quotes = new QuoteUpdateService(registry, readAdapter, persistence, false, 22, false)) {
            registry.start();
            CalculationService calc = new CalculationService(registry, readAdapter);
            WriteService ws = new WriteService(
                config, registry, readAdapter, writeAdapter, persistence, calc,
                new AuditLogService(tempDir), new AccountingRulesService(tempDir));

            try (FolioServer server = new FolioServer(config, registry, calc, quotes, ws)) {
                int port = server.start(0);
                String base = "http://127.0.0.1:" + port;
                HttpClient http = HttpClient.newHttpClient();

                JsonNode accounts = JSON.readTree(http.send(
                    HttpRequest.newBuilder(URI.create(base + "/api/v1/files/sample/accounts")).GET().build(),
                    HttpResponse.BodyHandlers.ofString()).body());
                String portfolioUuid = accounts.get("portfolios").get(0).get("uuid").asText();
                String accountUuid = accounts.get("portfolios").get(0).get("referenceAccountUuid").asText();
                String secUuid = JSON.readTree(http.send(
                    HttpRequest.newBuilder(URI.create(base + "/api/v1/files/sample/holdings")).GET().build(),
                    HttpResponse.BodyHandlers.ofString()).body()).get("holdings").get(0).get("securityUuid").asText();

                // Fix #9: Cross-origin mutating request from untrusted site -> 403 forbidden-origin
                HttpResponse<String> evilCors = http.send(
                    HttpRequest.newBuilder(URI.create(base + "/api/v1/files/sample/instruments"))
                        .header("Origin", "https://evil.example.com")
                        .header("Content-Type", "application/json")
                        .POST(HttpRequest.BodyPublishers.ofString("{\"name\":\"Evil\"}"))
                        .build(),
                    HttpResponse.BodyHandlers.ofString());
                assertEquals(403, evilCors.statusCode());
                assertTrue(evilCors.body().contains("forbidden-origin"));

                // Fix #11: Two identical same-day BUY partial fills with DISTINCT externalIds BOTH succeed (second emits warning)
                String fill1 = """
                    {"transactions":[{"type":"BUY","date":"2026-04-01","amount":100.00,"shares":1.0,
                      "securityUuid":"%s","portfolioUuid":"%s","accountUuid":"%s","externalId":"fill-A"}]}
                    """.formatted(secUuid, portfolioUuid, accountUuid);
                String fill2 = """
                    {"skipDuplicates":false,"transactions":[{"type":"BUY","date":"2026-04-01","amount":100.00,"shares":1.0,
                      "securityUuid":"%s","portfolioUuid":"%s","accountUuid":"%s","externalId":"fill-B"}]}
                    """.formatted(secUuid, portfolioUuid, accountUuid);
                assertEquals(201, post(http, base + "/api/v1/files/sample/transactions", fill1).statusCode());
                HttpResponse<String> fill2Res = post(http, base + "/api/v1/files/sample/transactions", fill2);
                assertEquals(201, fill2Res.statusCode(), "Distinct externalId must NOT be skipped/409 by PP heuristic");
                JsonNode fill2Json = JSON.readTree(fill2Res.body());
                assertEquals(1, fill2Json.get("created").size());
                assertFalse(fill2Json.get("warnings").isEmpty(), "PP heuristic match with new externalId should emit warning");
                assertEquals("duplicate-transaction", fill2Json.get("warnings").get(0).get("code").asText(),
                    fill2Json.toString());
                assertEquals("fill-B", fill2Json.get("warnings").get(0).at("/params/externalId").asText(),
                    fill2Json.toString());

                // Fix #12: FEES transaction with fees unit -> 422
                String badFees = """
                    {"transactions":[{"type":"FEES","date":"2026-04-02","amount":5.00,"fees":1.00,"accountUuid":"%s"}]}
                    """.formatted(accountUuid);
                assertEquals(422, post(http, base + "/api/v1/files/sample/transactions", badFees).statusCode());

                // Fix #13: PATCH currency of a security that already has transactions -> 422
                HttpResponse<String> badCurrPatch = http.send(
                    HttpRequest.newBuilder(URI.create(base + "/api/v1/files/sample/instruments/" + secUuid))
                        .header("Content-Type", "application/json")
                        .method("PATCH", HttpRequest.BodyPublishers.ofString("{\"currency\":\"USD\"}"))
                        .build(),
                    HttpResponse.BodyHandlers.ofString());
                assertEquals(422, badCurrPatch.statusCode());

                // Fix #16: Note injection containing "[ref:" -> 422
                String noteInj = """
                    {"transactions":[{"type":"DEPOSIT","date":"2026-04-03","amount":10.00,"accountUuid":"%s","note":"spoof [ref:fake]"}]}
                    """.formatted(accountUuid);
                assertEquals(422, post(http, base + "/api/v1/files/sample/transactions", noteInj).statusCode());

                // Fix #17: ?dryRun=false must NOT override body dryRun:true
                String bodyDry = """
                    {"dryRun":true,"transactions":[{"type":"DEPOSIT","date":"2026-04-04","amount":10.00,"accountUuid":"%s"}]}
                    """.formatted(accountUuid);
                HttpResponse<String> dryRes = post(http, base + "/api/v1/files/sample/transactions?dryRun=false", bodyDry);
                assertEquals(200, dryRes.statusCode());
                assertTrue(JSON.readTree(dryRes.body()).get("dryRun").asBoolean());

                // Fix #19: Reconcile with mismatched cash currency -> 422
                String badRecCurr = """
                    {"cashBalances":[{"accountUuid":"%s","balance":100.0,"currency":"CHF"}]}
                    """.formatted(accountUuid);
                assertEquals(422, post(http, base + "/api/v1/files/sample/reconcile", badRecCurr).statusCode());
            }
        }
    }

    private static HttpResponse<String> post(HttpClient http, String url, String body) throws Exception {
        return http.send(
            HttpRequest.newBuilder(URI.create(url))
                .header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(body))
                .build(),
            HttpResponse.BodyHandlers.ofString());
    }
}
