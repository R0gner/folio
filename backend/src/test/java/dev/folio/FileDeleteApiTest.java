package dev.folio;

import static org.junit.jupiter.api.Assertions.*;

import com.fasterxml.jackson.databind.JsonNode;
import dev.folio.core.model.CoreModels.QuoteFailure;
import dev.folio.service.FileSidecars;
import dev.folio.service.PersistenceService;
import java.net.http.HttpResponse;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.List;
import java.util.Set;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/**
 * End-to-end tests for safe portfolio file deletion ({@code DELETE /api/v1/files/{id}}),
 * extended backup summary fields, read-only & optimistic guards, and the WatchService
 * delete-to-recreate race fix.
 */
class FileDeleteApiTest {

    @TempDir
    Path tempDir;

    @Test
    void deleteWithKeepBackupsTakesPreDeleteSnapshotArchivesSidecarsAndKeepsAudit() throws Exception {
        try (TestApp app = TestApp.start(tempDir)) {
            // Create a write so there is at least 1 pre-write snapshot and an audit log
            app.changes("{\"changes\":[{\"op\":\"account.create\",\"input\":{\"name\":\"Savings\"}}]}", 200);
            // Add per-file accounting rules, daily backup (plus a prefix-collision sibling!), and a quote failure
            app.json("PUT", "/api/v1/files/sample/accounting-rules",
                "{\"content\":\"# Custom rules\\n- Keep it clean\",\"scope\":\"file\"}", 200);
            app.json("PUT", "/api/v1/files/sample/dashboards",
                "{\"dashboards\":[{\"name\":\"Mine\"}]}", 200);
            app.json("PUT", "/api/v1/files/sample/benchmarks", "{\"securityUuids\":[]}", 200);
            app.json("POST", "/api/v1/files/sample/live/yahoo-offer", "{\"securityUuids\":[]}", 200);
            Files.writeString(tempDir.resolve("accounting-rules.md"), "# Global rules");
            Path dailyDir = FileSidecars.dailyBackupDir(tempDir);
            Files.createDirectories(dailyDir);
            Files.writeString(dailyDir.resolve("sample-2026-12-10.xml"), "daily-sample");
            Path siblingDaily = Files.writeString(dailyDir.resolve("sample-2-2026-12-10.xml"), "daily-sibling");
            app.quoteSources.recordRefresh("sample", Set.of("sec-1"), Set.of(), List.of(new QuoteFailure("sec-1", "ACME", "YAHOO", "404")), null);
            app.quoteSources.recordRefresh("other", Set.of("sec-2"), Set.of(), List.of(new QuoteFailure("sec-2", "BETA", "YAHOO", "500")), null);

            // Verify extended GET /files/{id}/backups summary before delete
            JsonNode backupsBefore = app.get("/api/v1/files/sample/backups");
            assertEquals(1, backupsBefore.get("backups").size());
            assertEquals(1, backupsBefore.get("dailyBackupsCount").asInt());
            assertTrue(backupsBefore.get("hasCustomAccountingRules").asBoolean());
            assertTrue(backupsBefore.get("auditEntriesCount").asInt() >= 2);

            String liveShaBeforeDelete = PersistenceService.computeSha256(tempDir.resolve("sample.xml"));
            long revision = app.registry.require("sample").revision();

            // Delete with default deleteBackups=false
            JsonNode deleted = app.json("DELETE",
                "/api/v1/files/sample?expectedRevision=" + revision + "&source=web-ui", null, 200);
            assertEquals("sample", deleted.get("fileId").asText());
            assertEquals("sample.xml", deleted.get("fileName").asText());
            assertFalse(deleted.get("deletedBackups").asBoolean());
            assertEquals(0, deleted.get("deletedSnapshotsCount").asInt());
            assertEquals(0, deleted.get("deletedDailyBackupsCount").asInt());
            // 1 existing snapshot + 1 new pre-delete snapshot + 1 daily backup = 3
            assertEquals(3, deleted.get("keptBackupsCount").asInt());
            String preDeleteId = deleted.get("preDeleteSnapshotId").asText();
            assertNotNull(preDeleteId);
            assertFalse(preDeleteId.isBlank());
            assertFalse(deleted.get("deletedAccountingRules").asBoolean());
            assertFalse(deleted.get("deletedAuditLog").asBoolean());

            // Live file & active sidecar slots are gone
            assertFalse(Files.exists(tempDir.resolve("sample.xml")));
            assertFalse(Files.exists(FileSidecars.snapshotDir(tempDir, "sample")));
            assertFalse(Files.exists(dailyDir.resolve("sample-2026-12-10.xml")));
            assertFalse(Files.exists(FileSidecars.accountingRulesFile(tempDir, "sample")));
            assertFalse(Files.exists(FileSidecars.dashboardsFile(tempDir, "sample")));
            assertFalse(Files.exists(FileSidecars.benchmarksFile(tempDir, "sample")));
            assertFalse(Files.exists(FileSidecars.yahooOfferFile(tempDir, "sample")));
            assertEquals(0, app.get("/api/v1/files").get("files").size());
            assertEquals(404, app.send("GET", "/api/v1/files/sample/overview", null).statusCode());

            // Sibling daily backup & global rules untouched
            assertTrue(Files.exists(siblingDaily));
            assertTrue(Files.exists(tempDir.resolve("accounting-rules.md")));

            // Quote refresh failure for "sample" cleared; "other" kept
            assertFalse(app.quoteSources.lastRefreshFailures().containsKey("sample"));
            assertTrue(app.quoteSources.lastRefreshFailures().containsKey("other"));

            // Archived under backups/_deleted/sample-<ts>/ with exact pre-delete snapshot matching live file bytes
            Path deletedRoot = FileSidecars.deletedArchiveRoot(tempDir);
            assertTrue(Files.isDirectory(deletedRoot));
            List<Path> archives;
            try (var s = Files.list(deletedRoot)) {
                archives = s.filter(p -> p.getFileName().toString().startsWith("sample-")).toList();
            }
            assertEquals(1, archives.size());
            Path archiveDir = archives.get(0);
            Path preDeleteFile = archiveDir.resolve(preDeleteId);
            assertTrue(Files.isRegularFile(preDeleteFile));
            assertEquals(liveShaBeforeDelete, PersistenceService.computeSha256(preDeleteFile),
                "pre-delete snapshot must hold the exact last live file bytes");
            assertTrue(Files.isRegularFile(archiveDir.resolve("daily/sample-2026-12-10.xml")));
            assertTrue(Files.isRegularFile(archiveDir.resolve("sample.accounting.md")));
            assertTrue(Files.isRegularFile(archiveDir.resolve("sample.dashboards.json")));
            assertTrue(Files.isRegularFile(archiveDir.resolve("sample.benchmarks.json")));
            assertTrue(Files.isRegularFile(archiveDir.resolve("sample.live-quotes.json")));

            // Audit log ALWAYS kept with final FILE_DELETED entry
            Path auditFile = FileSidecars.auditLogFile(tempDir, "sample");
            assertTrue(Files.isRegularFile(auditFile));
            List<String> auditLines = Files.readAllLines(auditFile);
            JsonNode lastEntry = TestApp.JSON.readTree(auditLines.get(auditLines.size() - 1));
            assertEquals("FILE_DELETED", lastEntry.get("action").asText());
            assertEquals("web-ui", lastEntry.get("source").asText());
            assertEquals(preDeleteId, lastEntry.get("backupId").asText());
            assertEquals("file.delete", lastEntry.get("operations").get(0).asText());

            // Recreating a file with the exact same name starts completely clean (inherits no old backups/rules)
            JsonNode recreated = app.json("POST", "/api/v1/files", "{\"name\":\"sample\",\"format\":\"xml\"}", 201);
            assertEquals("sample", recreated.get("id").asText());
            JsonNode freshBackups = app.get("/api/v1/files/sample/backups");
            assertEquals(0, freshBackups.get("backups").size());
            assertEquals(0, freshBackups.get("dailyBackupsCount").asInt());
            assertFalse(freshBackups.get("hasCustomAccountingRules").asBoolean());
        }
    }

    @Test
    void deleteWithDeleteBackupsTrueRemovesSnapshotsDailyAndRulesButKeepsAudit() throws Exception {
        try (TestApp app = TestApp.start(tempDir)) {
            app.changes("{\"changes\":[{\"op\":\"account.create\",\"input\":{\"name\":\"Checking\"}}]}", 200);
            app.json("PUT", "/api/v1/files/sample/accounting-rules",
                "{\"content\":\"# File rules\",\"scope\":\"file\"}", 200);
            app.json("PUT", "/api/v1/files/sample/dashboards",
                "{\"dashboards\":[{\"name\":\"Mine\"}]}", 200);
            app.json("PUT", "/api/v1/files/sample/benchmarks", "{\"securityUuids\":[]}", 200);
            app.json("POST", "/api/v1/files/sample/live/yahoo-offer", "{\"securityUuids\":[]}", 200);
            Files.writeString(tempDir.resolve("accounting-rules.md"), "# Global rules");
            Path dailyDir = FileSidecars.dailyBackupDir(tempDir);
            Files.createDirectories(dailyDir);
            Files.writeString(dailyDir.resolve("sample-2026-12-10.xml"), "daily-1");
            Files.writeString(dailyDir.resolve("sample-2026-12-11.xml"), "daily-2");
            Path siblingDaily = Files.writeString(dailyDir.resolve("sample-2-2026-12-10.xml"), "keep-me");
            app.quoteSources.recordRefresh("sample", Set.of("sec-1"), Set.of(), List.of(new QuoteFailure("sec-1", "ACME", "YAHOO", "404")), null);

            JsonNode res = app.json("DELETE", "/api/v1/files/sample?deleteBackups=true&source=web-ui", null, 200);
            assertTrue(res.get("deletedBackups").asBoolean());
            assertEquals(1, res.get("deletedSnapshotsCount").asInt());
            assertEquals(2, res.get("deletedDailyBackupsCount").asInt());
            assertEquals(0, res.get("keptBackupsCount").asInt());
            assertTrue(res.get("preDeleteSnapshotId").isNull());
            assertTrue(res.get("deletedAccountingRules").asBoolean());
            assertFalse(res.get("deletedAuditLog").asBoolean());

            assertFalse(Files.exists(tempDir.resolve("sample.xml")));
            assertFalse(Files.exists(FileSidecars.snapshotDir(tempDir, "sample")));
            assertFalse(Files.exists(FileSidecars.deletedArchiveRoot(tempDir)));
            assertFalse(Files.exists(dailyDir.resolve("sample-2026-12-10.xml")));
            assertFalse(Files.exists(dailyDir.resolve("sample-2026-12-11.xml")));
            assertFalse(Files.exists(FileSidecars.accountingRulesFile(tempDir, "sample")));
            assertFalse(Files.exists(FileSidecars.dashboardsFile(tempDir, "sample")));
            assertFalse(Files.exists(FileSidecars.benchmarksFile(tempDir, "sample")));
            assertFalse(Files.exists(FileSidecars.yahooOfferFile(tempDir, "sample")));
            assertTrue(Files.exists(siblingDaily), "prefix-similar sibling daily backup must stay untouched");
            assertTrue(Files.exists(tempDir.resolve("accounting-rules.md")), "global accounting rules must stay untouched");
            assertFalse(app.quoteSources.lastRefreshFailures().containsKey("sample"));

            // Forensic audit trail stays intact
            Path auditFile = FileSidecars.auditLogFile(tempDir, "sample");
            assertTrue(Files.isRegularFile(auditFile));
            List<String> lines = Files.readAllLines(auditFile);
            assertEquals("FILE_DELETED", TestApp.JSON.readTree(lines.get(lines.size() - 1)).get("action").asText());
        }
    }

    @Test
    void deleteBlockedInReadOnlyModeAndNeverExposedOverMcp() throws Exception {
        try (TestApp app = TestApp.start(tempDir, true)) {
            HttpResponse<String> res = app.send("DELETE", "/api/v1/files/sample", null);
            assertEquals(403, res.statusCode(), res.body());
            assertEquals("read-only", TestApp.JSON.readTree(res.body()).path("code").asText());
            assertTrue(Files.exists(tempDir.resolve("sample.xml")));

            JsonNode tools = app.mcp("tools/list", "{}").path("result").path("tools");
            for (JsonNode tool : tools) {
                assertFalse(tool.path("name").asText().contains("delete_file"),
                    "MCP must never expose file deletion: " + tool.path("name").asText());
            }
        }
    }

    @Test
    void deleteRejectsStaleRevisionExternalEditAndUnknownFile() throws Exception {
        try (TestApp app = TestApp.start(tempDir)) {
            // Unknown file -> 404 file-not-found
            JsonNode missing = app.json("DELETE", "/api/v1/files/does-not-exist", null, 404);
            assertEquals("file-not-found", missing.path("code").asText());

            // Stale expectedRevision -> 409 file-changed
            long staleRev = app.registry.require("sample").revision() + 99;
            JsonNode stale = app.json("DELETE", "/api/v1/files/sample?expectedRevision=" + staleRev, null, 409);
            assertEquals("file-changed", stale.path("code").asText());
            assertTrue(Files.exists(tempDir.resolve("sample.xml")));

            // External edit on disk before watcher reloads -> 409 file-changed (I1: never silently delete external edit)
            Path live = tempDir.resolve("sample.xml");
            String original = Files.readString(live);
            Files.writeString(live, original + "\n<!-- external edit -->\n");
            JsonNode extConflict = app.json("DELETE", "/api/v1/files/sample", null, 409);
            assertEquals("file-changed", extConflict.path("code").asText());
            assertTrue(Files.exists(live));
        }
    }

    @Test
    void watchServiceDeleteThenImmediateRecreateKeepsNewFileRegistered() throws Exception {
        try (TestApp app = TestApp.startEmpty(tempDir)) {
            app.json("POST", "/api/v1/files", "{\"name\":\"RaceFile\"}", 201);
            assertTrue(Files.exists(tempDir.resolve("RaceFile.portfolio")));

            // Delete and immediately recreate the exact same filename within the 300 ms WatchService debounce window
            app.json("DELETE", "/api/v1/files/racefile", null, 200);
            JsonNode recreated = app.json("POST", "/api/v1/files", "{\"name\":\"RaceFile\",\"baseCurrency\":\"USD\"}", 201);
            assertEquals("racefile", recreated.get("id").asText());

            // Drop a sentinel file externally and wait for WatchService to discover it: once it appears,
            // the earlier ENTRY_DELETE event and its 300 ms debounce have both drained.
            Files.copy(TestApp.sampleFixture(), tempDir.resolve("sentinel.xml"));
            assertTrue(
                Poll.until(() -> app.registry.listFiles().stream().anyMatch(f -> f.id().equals("sentinel")),
                    Duration.ofSeconds(5)),
                "WatchService should discover sentinel.xml");

            // The recreated RaceFile must still be registered and readable!
            JsonNode files = app.get("/api/v1/files").get("files");
            boolean foundRaceFile = false;
            for (JsonNode f : files) {
                if ("racefile".equals(f.get("id").asText())) {
                    assertEquals("USD", f.get("baseCurrency").asText());
                    foundRaceFile = true;
                }
            }
            assertTrue(foundRaceFile, "Delayed ENTRY_DELETE must never evict a recreated file: " + files);
        }
    }

    @Test
    void createFileWithInitialAccountAndDepotCreatesNoPreWriteSnapshot() throws Exception {
        try (TestApp app = TestApp.startEmpty(tempDir)) {
            JsonNode created = app.json("POST", "/api/v1/files", """
                {"name":"Fresh Empty","baseCurrency":"CHF","accountName":"Cash","depotName":"Main Depot"}""", 201);
            assertEquals("fresh-empty", created.get("id").asText());
            assertEquals("CHF", created.get("baseCurrency").asText());
            assertEquals(1, created.get("accountsCount").asInt());
            assertEquals(1, created.get("portfoliosCount").asInt());
            assertEquals(0, created.get("transactionsCount").asInt());

            JsonNode backups = app.get("/api/v1/files/fresh-empty/backups");
            assertEquals(0, backups.get("backups").size(), "newly created empty file must have 0 snapshots");
            assertEquals(0, backups.get("dailyBackupsCount").asInt());

            JsonNode accounts = app.get("/api/v1/files/fresh-empty/accounts");
            assertEquals("Cash", accounts.at("/accounts/0/name").asText());
            assertEquals("CHF", accounts.at("/accounts/0/currency").asText());
            assertEquals("Main Depot", accounts.at("/portfolios/0/name").asText());
            assertEquals(accounts.at("/accounts/0/uuid").asText(), accounts.at("/portfolios/0/referenceAccountUuid").asText());
        }
    }
}
