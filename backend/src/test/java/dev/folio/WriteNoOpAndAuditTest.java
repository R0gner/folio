package dev.folio;

import static org.junit.jupiter.api.Assertions.*;

import com.fasterxml.jackson.databind.JsonNode;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/** Writes that change nothing leave no trace; audit entries say what changed; backups and the log line up. */
class WriteNoOpAndAuditTest {

    private static final String DEPOSIT_ACCOUNT = "e068fb14-2554-427e-b2d0-30dcc6e15717";
    private static final String BROKERAGE_DEPOT = "dc6fac85-6c6e-47f1-a968-2b5b84d90997";
    private static final String AMAZON = "3cfa101b-0558-4ec4-a9e5-baab4eeddb2a";

    @TempDir
    Path tempDir;

    @Test
    void updatesThatChangeNothingWriteNothing() throws Exception {
        try (TestApp app = TestApp.start(tempDir)) {
            app.changes("""
                {"changes":[{"op":"watchlist.create","input":{"name":"Empty"}},
                            {"op":"reportingPeriods.set","input":{"codes":["L1Y0","X"]}}]}""", 200);
            Trace before = Trace.of(app);

            for (String change : List.of(
                    "{\"op\":\"account.update\",\"input\":{\"uuid\":\"" + DEPOSIT_ACCOUNT + "\",\"name\":\"Deposit Account\",\"retired\":false}}",
                    "{\"op\":\"depot.update\",\"input\":{\"uuid\":\"" + BROKERAGE_DEPOT + "\",\"name\":\"Brokerage Account\"}}",
                    "{\"op\":\"instrument.update\",\"input\":{\"uuid\":\"" + AMAZON + "\",\"name\":\"Amazon.com Inc.\"}}",
                    "{\"op\":\"watchlist.update\",\"input\":{\"name\":\"Empty\",\"remove\":[\"" + AMAZON + "\"]}}",
                    "{\"op\":\"reportingPeriods.set\",\"input\":{\"codes\":[\"L1Y0\",\"X\"]}}")) {
                JsonNode res = app.changes("{\"changes\":[" + change + "]}", 200);
                assertFalse(res.get("changed").asBoolean(), change + " -> " + res);
                assertTrue(res.get("backupId").isNull(), change);
            }
            // The resource-style PATCH goes through the same operation
            JsonNode patched = app.json("PATCH", "/api/v1/files/sample/accounts/" + DEPOSIT_ACCOUNT,
                "{\"retired\":false}", 200);
            assertTrue(patched.get("backupId").isNull());
            assertEquals(before, Trace.of(app));
        }
    }

    @Test
    void accountAndDepotUpdatesRecordTheChangedFieldsAndTheNewState() throws Exception {
        try (TestApp app = TestApp.start(tempDir)) {
            app.changes("""
                {"changes":[{"op":"account.update","input":{"uuid":"%s","name":"Renamed","note":"n"}}]}"""
                .formatted(DEPOSIT_ACCOUNT), 200);
            JsonNode change = lastAudit(app).get("changes").get(0);
            assertEquals(List.of("name", "note"), texts(change.get("fields")));
            assertEquals("Renamed", change.get("target").asText());

            app.json("PATCH", "/api/v1/files/sample/accounts/" + BROKERAGE_DEPOT, "{\"retired\":true}", 200);
            JsonNode retired = lastAudit(app);
            assertEquals(List.of("retired"), texts(retired.get("changes").get(0).get("fields")));
            assertTrue(retired.get("summary").asText().endsWith(", inactive"), retired.toString());

            app.json("PATCH", "/api/v1/files/sample/accounts/" + BROKERAGE_DEPOT, "{\"retired\":false}", 200);
            JsonNode active = lastAudit(app);
            assertEquals(List.of("retired"), texts(active.get("changes").get(0).get("fields")));
            assertTrue(active.get("summary").asText().endsWith(", active"), active.toString());
        }
    }

    @Test
    void quoteRefreshWithoutNewQuotesWritesNothing() throws Exception {
        try (TestApp app = TestApp.start(tempDir)) {
            // A feed URL nothing listens on: the download finds no quotes
            String uuid = app.changes("""
                {"changes":[{"op":"instrument.create","input":{"name":"Unreachable","feed":"GENERIC_HTML_TABLE",
                  "feedUrl":"http://127.0.0.1:9/quotes"}}]}""", 200).get("results").get(0).get("uuid").asText();
            Trace before = Trace.of(app);

            JsonNode res = app.changes("""
                {"changes":[{"op":"instrument.refreshQuotes","input":{"uuid":"%s"}}]}""".formatted(uuid), 200);
            assertFalse(res.get("changed").asBoolean(), res.toString());
            assertTrue(res.get("backupId").isNull());
            assertEquals("no-new-quotes", res.get("warnings").get(0).get("code").asText(), res.toString());
            assertEquals("Unreachable", res.get("warnings").get(0).at("/params/security").asText(), res.toString());
            assertTrue(res.get("warnings").toString().contains("No new quotes"), res.toString());
            assertEquals(before, Trace.of(app));
        }
    }

    @Test
    void failedSaveLeavesNoSnapshotBehind() throws Exception {
        try (TestApp app = TestApp.start(tempDir)) {
            Trace before = Trace.of(app);
            // A directory where the save wants its temp file makes the save fail after the snapshot
            Path tmp = tempDir.resolve(".sample.xml.folio.tmp");
            Files.createDirectory(tmp);
            Files.writeString(tmp.resolve("blocker"), "x");
            app.changes("""
                {"changes":[{"op":"account.create","input":{"name":"Never"}}]}""", 500);
            Files.delete(tmp.resolve("blocker"));
            Files.delete(tmp);

            assertEquals(before, Trace.of(app));
            assertFalse(app.get("/api/v1/files/sample/accounts").toString().contains("Never"));
        }
    }

    @Test
    void backupsCarryTheirSnapshotTimeAndTheTriggeringAuditEntry() throws Exception {
        try (TestApp app = TestApp.start(tempDir)) {
            String backupId = app.changes("""
                {"changes":[{"op":"account.create","input":{"name":"A"}}]}""", 200).get("backupId").asText();
            JsonNode backup = app.get("/api/v1/files/sample/backups").get("backups").get(0);
            assertEquals(backupId, backup.get("backupId").asText());
            Instant stamped = Instant.from(DateTimeFormatter.ofPattern("yyyyMMdd'T'HHmmssSSS'Z'")
                .withZone(ZoneOffset.UTC).parse(backupId.substring(0, backupId.indexOf('-'))));
            assertEquals(stamped, Instant.parse(backup.get("createdAt").asText()));
            assertEquals("ACCOUNT_CREATED", backup.get("trigger").get("action").asText());

            JsonNode restored = app.json("POST", "/api/v1/files/sample/backups/" + backupId + "/restore?source=web-ui",
                "{}", 200);
            JsonNode audit = lastAudit(app);
            assertEquals("BACKUP_RESTORED", audit.get("action").asText());
            assertEquals("web-ui", audit.get("source").asText());
            assertEquals("backup.restore", audit.get("changes").get(0).get("op").asText());
            assertEquals(backupId, audit.get("changes").get(0).get("target").asText());
            JsonNode safety = app.get("/api/v1/files/sample/backups").get("backups").get(0);
            assertEquals(restored.get("preRestoreBackupId").asText(), safety.get("backupId").asText());
            assertEquals("BACKUP_RESTORED", safety.get("trigger").get("action").asText());
        }
    }

    @Test
    void auditLogPagesNewestFirstWithTotalCount() throws Exception {
        try (TestApp app = TestApp.start(tempDir)) {
            for (int i = 0; i < 5; i++) {
                app.changes("{\"changes\":[{\"op\":\"account.create\",\"input\":{\"name\":\"P" + i + "\"}}]}", 200);
            }
            JsonNode first = app.get("/api/v1/files/sample/audit?limit=2");
            assertEquals(5, first.get("totalCount").asInt());
            assertEquals(0, first.get("offset").asInt());
            assertEquals("P4", first.get("entries").get(0).get("changes").get(0).get("target").asText());
            JsonNode last = app.get("/api/v1/files/sample/audit?limit=2&offset=4");
            assertEquals(1, last.get("entries").size());
            assertEquals("P0", last.get("entries").get(0).get("changes").get(0).get("target").asText());
            assertEquals(5, app.tool("folio_get_audit_log", "{\"fileId\":\"sample\",\"limit\":1,\"offset\":2}")
                .get("totalCount").asInt());
        }
    }

    @Test
    void accountingRulesSavesAreSerializedAndKeptByteForByte() throws Exception {
        try (TestApp app = TestApp.start(tempDir)) {
            ExecutorService pool = Executors.newFixedThreadPool(8);
            try {
                List<Future<Integer>> saves = new ArrayList<>();
                for (int i = 0; i < 16; i++) {
                    String body = "{\"content\":\"# Rules " + i + "\\n\"}";
                    saves.add(pool.submit(() ->
                        app.send("PUT", "/api/v1/files/sample/accounting-rules", body).statusCode()));
                }
                for (Future<Integer> f : saves) assertEquals(200, f.get());
            } finally {
                pool.shutdownNow();
            }

            String content = "  # MCP rules\n\n- line\n\n";
            app.tool("folio_save_accounting_rules", "{\"fileId\":\"sample\",\"content\":\"  # MCP rules\\n\\n- line\\n\\n\"}");
            assertEquals(content, Files.readString(tempDir.resolve("sample.accounting.md"), StandardCharsets.UTF_8));

            // The audit entry carries the source label and a line diff against the rules before
            app.tool("folio_save_accounting_rules",
                "{\"fileId\":\"sample\",\"source\":\"agent-x\",\"content\":\"  # MCP rules\\n\\n- changed\\n\\n\"}");
            JsonNode entry = lastAudit(app);
            assertEquals("agent-x", entry.get("source").asText());
            JsonNode change = entry.get("changes").get(0);
            assertEquals("rules.save", change.get("op").asText());
            String diff = change.get("diff").asText();
            assertTrue(diff.contains("- - line\n") && diff.contains("+ - changed\n"), diff);
        }
    }

    private static JsonNode lastAudit(TestApp app) throws Exception {
        return app.get("/api/v1/files/sample/audit?limit=1").get("entries").get(0);
    }

    private static List<String> texts(JsonNode array) {
        List<String> out = new ArrayList<>();
        array.forEach(n -> out.add(n.asText()));
        return out;
    }

    /** Everything a write leaves behind: revision, file checksum, backups and audit entries. */
    private record Trace(long revision, String sha256, int backups, int auditEntries) {
        static Trace of(TestApp app) throws Exception {
            JsonNode file = app.get("/api/v1/files").get("files").get(0);
            return new Trace(file.get("revision").asLong(),
                dev.folio.service.PersistenceService.computeSha256(app.dataDir.resolve("sample.xml")),
                app.backupCount(), app.get("/api/v1/files/sample/audit?limit=1").get("totalCount").asInt());
        }
    }
}
