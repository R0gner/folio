package dev.folio;

import static org.junit.jupiter.api.Assertions.*;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import dev.folio.api.FolioServer;
import dev.folio.core.PortfolioClientAdapter;
import dev.folio.core.PortfolioImportAdapter;
import dev.folio.core.PortfolioWriteAdapter;
import dev.folio.service.AccountingRulesService;
import dev.folio.service.AuditLogService;
import dev.folio.service.CalculationService;
import dev.folio.service.FolioConfig;
import dev.folio.service.ImportService;
import dev.folio.service.PersistenceService;
import dev.folio.service.PortfolioRegistry;
import dev.folio.service.QuoteUpdateService;
import dev.folio.service.WriteService;
import java.io.ByteArrayOutputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Map;
import java.util.Set;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

class McpAndImportTest {

    private static final ObjectMapper JSON = new ObjectMapper();

    @TempDir
    Path tempDir;

    private record RunningApp(
        FolioServer server,
        PortfolioRegistry registry,
        QuoteUpdateService quotes,
        String baseUrl
    ) implements AutoCloseable {
        @Override
        public void close() {
            quotes.close();
            server.close();
            registry.close();
        }
    }

    private RunningApp startApp(boolean readOnly) throws Exception {
        Path source = Path.of(System.getProperty("folio.fixtures.dir", "../fixtures"), "sample.xml");
        Path dest = tempDir.resolve("sample.xml");
        if (!Files.exists(dest)) {
            Files.copy(source, dest);
        }
        FolioConfig config = new FolioConfig(
            0, tempDir, null, "none", null, Set.of(), Map.of(), false, 7, false, 22, readOnly, 20, Set.of());
        PortfolioClientAdapter readAdapter = new PortfolioClientAdapter();
        PortfolioWriteAdapter writeAdapter = new PortfolioWriteAdapter(readAdapter);
        PortfolioImportAdapter importAdapter = new PortfolioImportAdapter();
        PersistenceService persistence = new PersistenceService(readAdapter, false, 7, 20);
        PortfolioRegistry registry = new PortfolioRegistry(tempDir, readAdapter, Map.of());
        registry.start();
        CalculationService calc = new CalculationService(registry, readAdapter);
        QuoteUpdateService quotes = new QuoteUpdateService(registry, readAdapter, persistence, false, 22, readOnly);
        AuditLogService audit = new AuditLogService(tempDir);
        AccountingRulesService rules = new AccountingRulesService(tempDir);
        WriteService writeService = new WriteService(
            config, registry, readAdapter, writeAdapter, persistence, calc, audit, rules);
        ImportService importService = new ImportService(
            config, registry, readAdapter, importAdapter, persistence, calc, audit);
        FolioServer server = new FolioServer(
            config, registry, calc, quotes, writeService, importService, rules);
        int port = server.start(0);
        return new RunningApp(server, registry, quotes, "http://127.0.0.1:" + port);
    }

    @Test
    void mcpStreamableHttpInitializeToolsResourcesPromptsAndWriteLifecycle() throws Exception {
        try (RunningApp app = startApp(false)) {
            HttpClient http = HttpClient.newHttpClient();
            String base = app.baseUrl();

            // Health exposes readOnly=false
            JsonNode health = JSON.readTree(http.send(
                HttpRequest.newBuilder(URI.create(base + "/api/v1/health")).GET().build(),
                HttpResponse.BodyHandlers.ofString()).body());
            assertFalse(health.get("readOnly").asBoolean());

            // GET /mcp & DELETE /mcp -> 405
            assertEquals(405, http.send(
                HttpRequest.newBuilder(URI.create(base + "/mcp")).GET().build(),
                HttpResponse.BodyHandlers.ofString()).statusCode());
            assertEquals(405, http.send(
                HttpRequest.newBuilder(URI.create(base + "/mcp")).DELETE().build(),
                HttpResponse.BodyHandlers.ofString()).statusCode());

            // 1. initialize
            JsonNode init = mcpCall(http, base, 1, "initialize",
                "{\"protocolVersion\":\"2025-03-26\",\"clientInfo\":{\"name\":\"test\"}}");
            assertEquals("2025-03-26", init.path("result").path("protocolVersion").asText());
            assertEquals("folio", init.path("result").path("serverInfo").path("name").asText());

            // 2. notifications/initialized -> 202
            HttpResponse<String> notif = http.send(
                HttpRequest.newBuilder(URI.create(base + "/mcp"))
                    .header("Content-Type", "application/json")
                    .POST(HttpRequest.BodyPublishers.ofString(
                        "{\"jsonrpc\":\"2.0\",\"method\":\"notifications/initialized\"}"))
                    .build(),
                HttpResponse.BodyHandlers.ofString());
            assertEquals(202, notif.statusCode());

            // 3. tools/list -> 17 tools
            JsonNode tools = mcpCall(http, base, 2, "tools/list", "{}");
            assertEquals(17, tools.path("result").path("tools").size());

            // 4. tools/call read tools
            JsonNode filesRes = callTool(http, base, 3, "folio_list_files", "{}");
            assertEquals("sample", filesRes.get("files").get(0).get("id").asText());

            JsonNode accountsRes = callTool(http, base, 4, "folio_list_accounts", "{\"fileId\":\"sample\"}");
            String accountUuid = accountsRes.get("accounts").get(0).get("uuid").asText();
            double initialCash = accountsRes.get("accounts").get(0).get("balance").asDouble();

            // 5. tools/call write dryRun -> commit -> reconcile -> restore
            String txArgs = """
                {
                  "fileId": "sample",
                  "dryRun": true,
                  "transactions": [{
                    "type": "DEPOSIT",
                    "date": "2026-05-01",
                    "amount": 250.00,
                    "accountUuid": "%s",
                    "externalId": "mcp:dep-1",
                    "note": "MCP deposit"
                  }]
                }
                """.formatted(accountUuid);
            JsonNode dry = callTool(http, base, 5, "folio_create_transactions", txArgs);
            assertTrue(dry.get("dryRun").asBoolean());
            assertTrue(dry.get("backupId").isNull());

            JsonNode committed = callTool(http, base, 6, "folio_create_transactions",
                txArgs.replace("\"dryRun\": true", "\"dryRun\": false"));
            assertFalse(committed.get("dryRun").asBoolean());
            String backupId = committed.get("backupId").asText();
            assertNotNull(backupId);

            // Reconcile cash matches initialCash + 250
            String recArgs = """
                {"fileId":"sample","cashBalances":[{"accountUuid":"%s","balance":%s}]}
                """.formatted(accountUuid, initialCash + 250.0);
            JsonNode rec = callTool(http, base, 7, "folio_reconcile_portfolio", recArgs);
            assertTrue(rec.get("reconciled").asBoolean());

            // Restore backup via MCP
            JsonNode restored = callTool(http, base, 8, "folio_restore_backup",
                "{\"fileId\":\"sample\",\"backupId\":\"" + backupId + "\"}");
            assertEquals(backupId, restored.get("restoredBackupId").asText());

            // 6. resources/list & resources/read
            JsonNode resList = mcpCall(http, base, 9, "resources/list", "{}");
            assertTrue(resList.path("result").path("resources").size() >= 2);
            JsonNode resRead = mcpCall(http, base, 10, "resources/read",
                "{\"uri\":\"folio://files/sample/accounting-rules\"}");
            assertTrue(resRead.path("result").path("contents").get(0).path("text").asText().contains("BuySellEntry"));

            // 7. prompts/list & prompts/get
            JsonNode prompts = mcpCall(http, base, 11, "prompts/list", "{}");
            assertEquals("folio-broker-sync", prompts.path("result").path("prompts").get(0).path("name").asText());
            JsonNode prompt = mcpCall(http, base, 12, "prompts/get",
                "{\"name\":\"folio-broker-sync\",\"arguments\":{\"fileId\":\"sample\",\"broker\":\"Scalable\"}}");
            String promptText = prompt.path("result").path("messages").get(0).path("content").path("text").asText();
            assertTrue(promptText.contains("Scalable"));
            assertTrue(promptText.contains("folio_reconcile_portfolio"));
        }
    }

    @Test
    void mcpReadOnlyModeReturnsIsErrorForMutatingTools() throws Exception {
        try (RunningApp app = startApp(true)) {
            HttpClient http = HttpClient.newHttpClient();
            String base = app.baseUrl();

            JsonNode health = JSON.readTree(http.send(
                HttpRequest.newBuilder(URI.create(base + "/api/v1/health")).GET().build(),
                HttpResponse.BodyHandlers.ofString()).body());
            assertTrue(health.get("readOnly").asBoolean());

            JsonNode resp = mcpCall(http, base, 1, "tools/call",
                "{\"name\":\"folio_create_instrument\",\"arguments\":{\"fileId\":\"sample\",\"name\":\"Blocked\"}}");
            assertTrue(resp.path("result").path("isError").asBoolean());
            assertTrue(resp.path("result").path("content").get(0).path("text").asText().contains("read-only"));
        }
    }

    @Test
    void csvImportDryRunCommitDuplicateDetectionAndPdfGracefulHandling() throws Exception {
        try (RunningApp app = startApp(false)) {
            HttpClient http = HttpClient.newHttpClient();
            String base = app.baseUrl();

            int initialTxCount = JSON.readTree(http.send(
                HttpRequest.newBuilder(URI.create(base + "/api/v1/files/sample/transactions?limit=1")).GET().build(),
                HttpResponse.BodyHandlers.ofString()).body()).get("totalCount").asInt();

            String csvContent = "Date;Type;Value;Transaction Currency;Note\n2026-06-15;Deposit;123.45;EUR;CSV Import Test\n";

            // 1. CSV dryRun=true -> preview without mutation
            HttpResponse<String> dryRes = postMultipart(
                http, base + "/api/v1/files/sample/import/csv?dryRun=true&preset=generic",
                "file", "deposit.csv", "text/csv", csvContent.getBytes(StandardCharsets.UTF_8));
            assertEquals(200, dryRes.statusCode(), dryRes.body());
            JsonNode dryJson = JSON.readTree(dryRes.body());
            assertTrue(dryJson.get("dryRun").asBoolean());
            assertTrue(dryJson.get("backupId").isNull());
            assertEquals(1, dryJson.get("items").size());
            assertEquals(123.45, dryJson.get("items").get(0).get("amount").asDouble(), 0.01);
            assertFalse(dryJson.get("items").get(0).get("duplicate").asBoolean());
            assertEquals(initialTxCount, JSON.readTree(http.send(
                HttpRequest.newBuilder(URI.create(base + "/api/v1/files/sample/transactions?limit=1")).GET().build(),
                HttpResponse.BodyHandlers.ofString()).body()).get("totalCount").asInt());

            // 2. CSV dryRun=false -> commits with Pre-Write Snapshot & Audit Log
            HttpResponse<String> commitRes = postMultipart(
                http, base + "/api/v1/files/sample/import/csv?dryRun=false&preset=generic",
                "file", "deposit.csv", "text/csv", csvContent.getBytes(StandardCharsets.UTF_8));
            assertEquals(201, commitRes.statusCode(), commitRes.body());
            JsonNode commitJson = JSON.readTree(commitRes.body());
            assertFalse(commitJson.get("dryRun").asBoolean());
            assertEquals(1, commitJson.get("importedCount").asInt());
            assertNotNull(commitJson.get("backupId").asText());

            int afterTxCount = JSON.readTree(http.send(
                HttpRequest.newBuilder(URI.create(base + "/api/v1/files/sample/transactions?limit=1")).GET().build(),
                HttpResponse.BodyHandlers.ofString()).body()).get("totalCount").asInt();
            assertEquals(initialTxCount + 1, afterTxCount);

            // 3. Re-upload same CSV -> PP DetectDuplicatesAction flags duplicate=true
            HttpResponse<String> dupRes = postMultipart(
                http, base + "/api/v1/files/sample/import/csv?dryRun=true&preset=generic",
                "file", "deposit.csv", "text/csv", csvContent.getBytes(StandardCharsets.UTF_8));
            assertEquals(200, dupRes.statusCode());
            JsonNode dupJson = JSON.readTree(dupRes.body());
            assertTrue(dupJson.get("items").get(0).get("duplicate").asBoolean());
            assertEquals(1, dupJson.get("skippedDuplicates").asInt());

            // 4. PDF endpoint gracefully handles non-matching PDF without 500
            HttpResponse<String> pdfRes = postMultipart(
                http, base + "/api/v1/files/sample/import/pdf?dryRun=true",
                "files", "empty.pdf", "application/pdf", "%PDF-1.4\n%%EOF\n".getBytes(StandardCharsets.UTF_8));
            assertEquals(200, pdfRes.statusCode(), pdfRes.body());
            JsonNode pdfJson = JSON.readTree(pdfRes.body());
            assertEquals(1, pdfJson.get("files").size());
        }
    }

    private static JsonNode mcpCall(HttpClient http, String base, int id, String method, String paramsJson) throws Exception {
        String body = "{\"jsonrpc\":\"2.0\",\"id\":" + id + ",\"method\":\"" + method + "\",\"params\":" + paramsJson + "}";
        HttpResponse<String> res = http.send(
            HttpRequest.newBuilder(URI.create(base + "/mcp"))
                .header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(body))
                .build(),
            HttpResponse.BodyHandlers.ofString());
        assertEquals(200, res.statusCode(), "MCP " + method + " -> " + res.body());
        return JSON.readTree(res.body());
    }

    private static JsonNode callTool(HttpClient http, String base, int id, String toolName, String argsJson) throws Exception {
        JsonNode resp = mcpCall(http, base, id, "tools/call",
            "{\"name\":\"" + toolName + "\",\"arguments\":" + argsJson + "}");
        assertFalse(resp.path("result").path("isError").asBoolean(),
            "Tool " + toolName + " failed: " + resp.path("result").path("content"));
        String text = resp.path("result").path("content").get(0).path("text").asText();
        return JSON.readTree(text);
    }

    private static HttpResponse<String> postMultipart(HttpClient http, String url, String fieldName,
                                                      String filename, String contentType, byte[] data) throws Exception {
        String boundary = "----FolioTestBoundary12345";
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        out.write(("--" + boundary + "\r\n").getBytes(StandardCharsets.UTF_8));
        out.write(("Content-Disposition: form-data; name=\"" + fieldName + "\"; filename=\"" + filename + "\"\r\n")
            .getBytes(StandardCharsets.UTF_8));
        out.write(("Content-Type: " + contentType + "\r\n\r\n").getBytes(StandardCharsets.UTF_8));
        out.write(data);
        out.write(("\r\n--" + boundary + "--\r\n").getBytes(StandardCharsets.UTF_8));

        return http.send(
            HttpRequest.newBuilder(URI.create(url))
                .header("Content-Type", "multipart/form-data; boundary=" + boundary)
                .POST(HttpRequest.BodyPublishers.ofByteArray(out.toByteArray()))
                .build(),
            HttpResponse.BodyHandlers.ofString());
    }
}
