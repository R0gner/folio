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
            0, tempDir, null, "none", null, Set.of(), Map.of(), false, 7, false, 22, readOnly, 20);
        PortfolioClientAdapter readAdapter = new PortfolioClientAdapter();
        PortfolioWriteAdapter writeAdapter = new PortfolioWriteAdapter();
        PersistenceService persistence = new PersistenceService(readAdapter, false, 7, 20);
        PortfolioRegistry registry = new PortfolioRegistry(tempDir, readAdapter, Map.of());
        registry.start();
        CalculationService calc = new CalculationService(registry, readAdapter);
        QuoteUpdateService quotes = new QuoteUpdateService(registry, readAdapter, persistence, false, 22, readOnly);
        AuditLogService audit = new AuditLogService(tempDir);
        AccountingRulesService rules = new AccountingRulesService(tempDir);
        WriteService writeService = new WriteService(
            config, registry, readAdapter, writeAdapter, persistence, calc, audit, rules);
        ImportService importService = new ImportService(writeService.executor());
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

            // 3. tools/list
            JsonNode tools = mcpCall(http, base, 2, "tools/list", "{}");
            java.util.Set<String> toolNames = new java.util.HashSet<>();
            tools.path("result").path("tools").forEach(t -> toolNames.add(t.path("name").asText()));
            assertTrue(toolNames.containsAll(Set.of("folio_list_files", "folio_create_transactions",
                "folio_apply_changes", "folio_describe_operations")), toolNames.toString());

            // 4. tools/call read tools
            JsonNode filesRes = callTool(http, base, 3, "folio_list_files", "{}");
            assertEquals("sample", filesRes.get("files").get(0).get("id").asText());

            JsonNode accountsRes = callTool(http, base, 4, "folio_list_accounts", "{\"fileId\":\"sample\"}");
            String accountUuid = accountsRes.get("accounts").get(0).get("uuid").asText();
            double initialCash = accountsRes.get("accounts").get(0).get("balance").asDouble();

            JsonNode ledgerRes = callTool(http, base, 40, "folio_get_ledger",
                "{\"fileId\":\"sample\",\"uuid\":\"" + accountUuid + "\",\"limit\":5}");
            assertEquals("ACCOUNT", ledgerRes.get("kind").asText());
            assertEquals(initialCash, ledgerRes.get("balance").asDouble(), 0.01);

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

            // 7. prompts/list & prompts/get (folio-broker-sync + folio-discover-accounting-rules)
            JsonNode prompts = mcpCall(http, base, 11, "prompts/list", "{}");
            assertEquals(2, prompts.path("result").path("prompts").size());
            JsonNode prompt = mcpCall(http, base, 12, "prompts/get",
                "{\"name\":\"folio-broker-sync\",\"arguments\":{\"fileId\":\"sample\",\"broker\":\"Scalable\"}}");
            String promptText = prompt.path("result").path("messages").get(0).path("content").path("text").asText();
            assertTrue(promptText.contains("Scalable"));
            assertTrue(promptText.contains("folio_reconcile_portfolio"));
            assertTrue(promptText.contains("folio-discover-accounting-rules"),
                "When starter template is active, folio-broker-sync should suggest discovery prompt");

            JsonNode discoverPrompt = mcpCall(http, base, 13, "prompts/get",
                "{\"name\":\"folio-discover-accounting-rules\",\"arguments\":{\"fileId\":\"sample\"}}");
            String discoverText = discoverPrompt.path("result").path("messages").get(0).path("content").path("text").asText();
            assertTrue(discoverText.contains("folio_list_instruments"));
            assertTrue(discoverText.contains("folio_save_accounting_rules"));
            assertTrue(discoverText.contains("GENERIC_HTML_TABLE"), "Discovery prompt must instruct documenting feedUrl patterns");

            // 8. MCP folio_list_instruments, folio_list_taxonomies, folio_assign_taxonomies & folio_save_accounting_rules
            JsonNode mcpInsts = callTool(http, base, 14, "folio_list_instruments", "{\"fileId\":\"sample\"}");
            assertTrue(mcpInsts.get("instruments").size() > 0);
            assertTrue(mcpInsts.get("instruments").get(0).has("feed"));
            assertTrue(mcpInsts.get("instruments").get(0).has("taxonomies"));

            JsonNode mcpTaxes = callTool(http, base, 15, "folio_list_taxonomies", "{\"fileId\":\"sample\"}");
            assertTrue(mcpTaxes.get("taxonomies").size() > 0);
            String taxId = mcpTaxes.get("taxonomies").get(0).get("id").asText();
            String catId = mcpTaxes.get("taxonomies").get(0).get("categories").get(0).get("id").asText();
            String firstSecUuid = mcpInsts.get("instruments").get(0).get("uuid").asText();

            JsonNode mcpAssign = callTool(http, base, 16, "folio_assign_taxonomies",
                """
                {"fileId":"sample","uuid":"%s","dryRun":false,"assignments":[{"taxonomyId":"%s","categoryId":"%s","weight":10000}]}
                """.formatted(firstSecUuid, taxId, catId));
            assertEquals(1, mcpAssign.get("assigned").size());
            assertNotNull(mcpAssign.get("backupId").asText());

            JsonNode savedRules = callTool(http, base, 17, "folio_save_accounting_rules",
                "{\"fileId\":\"sample\",\"content\":\"# Custom MCP Rules\\n1. Always BUY/SELL\",\"scope\":\"file\"}");
            assertTrue(savedRules.get("custom").asBoolean());
            assertEquals("file", savedRules.get("source").asText());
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
            HttpResponse<String> dryRes = TestApp.postMultipart(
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
            HttpResponse<String> commitRes = TestApp.postMultipart(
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
            HttpResponse<String> dupRes = TestApp.postMultipart(
                http, base + "/api/v1/files/sample/import/csv?dryRun=true&preset=generic",
                "file", "deposit.csv", "text/csv", csvContent.getBytes(StandardCharsets.UTF_8));
            assertEquals(200, dupRes.statusCode());
            JsonNode dupJson = JSON.readTree(dupRes.body());
            assertTrue(dupJson.get("items").get(0).get("duplicate").asBoolean());
            assertFalse(dupJson.at("/items/0/duplicateOf/ownerName").asText().isEmpty(), dupJson.toString());
            assertEquals(1, dupJson.get("skippedDuplicates").asInt());

            // 4. PDF endpoint gracefully handles non-matching PDF without 500
            HttpResponse<String> pdfRes = TestApp.postMultipart(
                http, base + "/api/v1/files/sample/import/pdf?dryRun=true",
                "files", "empty.pdf", "application/pdf", "%PDF-1.4\n%%EOF\n".getBytes(StandardCharsets.UTF_8));
            assertEquals(200, pdfRes.statusCode(), pdfRes.body());
            JsonNode pdfJson = JSON.readTree(pdfRes.body());
            assertEquals(1, pdfJson.get("files").size());
        }
    }

    private static JsonNode csvPreview(HttpClient http, String base, String preset, String csv) throws Exception {
        HttpResponse<String> res = TestApp.postMultipart(
            http, base + "/api/v1/files/sample/import/csv?dryRun=true&preset=" + preset,
            "file", "upload.csv", "text/csv", csv.getBytes(StandardCharsets.UTF_8));
        assertEquals(200, res.statusCode(), res.body());
        return JSON.readTree(res.body());
    }

    @Test
    void csvImportFallsBackToTheGenericImporterAndReportsBadRowsPerLine() throws Exception {
        try (RunningApp app = startApp(false)) {
            HttpClient http = HttpClient.newHttpClient();
            String base = app.baseUrl();
            String header = "Date;Type;Value;Transaction Currency;Note\n";

            // Auto tries the Trade Republic and XTB extractors first, then PP's generic CSV importer.
            JsonNode auto = csvPreview(http, base, "auto", header + "2026-06-15;Deposit;123.45;EUR;x\n");
            assertEquals(1, auto.get("items").size(), auto.toString());
            assertEquals("2026-06-15", auto.at("/items/0/date").asText());
            for (String preset : new String[] {"traderepublic", "xtb"}) {
                JsonNode res = csvPreview(http, base, preset, header + "2026-06-15;Deposit;123.45;EUR;x\n");
                assertEquals(0, res.get("items").size(), res.toString());
                assertFalse(res.at("/files/0/errors").isEmpty(), res.toString());
            }

            // A German date picks PP's dd.MM.yyyy format instead of a lenient yyyy.MM.dd rollover.
            JsonNode german = csvPreview(http, base, "generic", header + "15.06.2026;Deposit;123.45;EUR;x\n");
            assertEquals("2026-06-15", german.at("/items/0/date").asText(), german.toString());

            // An impossible date is a line error, never another day.
            JsonNode leap = csvPreview(http, base, "generic",
                header + "2024-02-29;Deposit;1;EUR;ok\n2025-02-29;Deposit;7.50;EUR;bad\n");
            assertEquals(1, leap.get("items").size(), leap.toString());
            assertEquals("2024-02-29", leap.at("/items/0/date").asText());
            assertEquals(1, leap.at("/files/0/errors").size(), leap.toString());

            // What is wrong comes as a code with its values, so the UI can say it in the user's language.
            JsonNode problem = leap.at("/files/0/problems/0");
            assertEquals("invalid-value", problem.get("code").asText(), leap.toString());
            assertEquals(3, problem.get("line").asInt());
            assertEquals("date", problem.get("field").asText());
            assertEquals("2025-02-29", problem.get("value").asText());
            assertEquals("account-transaction", leap.at("/files/0/csvType").asText());

            // A row shorter than the header lacks its last columns, nothing more.
            JsonNode shortRow = csvPreview(http, base, "generic", header + "2026-06-15;Deposit\n");
            assertEquals(0, shortRow.get("items").size(), shortRow.toString());
            assertEquals("missing-field value", shortRow.at("/files/0/problems/0/code").asText() + " "
                + shortRow.at("/files/0/problems/0/field").asText(), shortRow.toString());
        }
    }

    @Test
    void csvPreviewCountsBookingsOnlyAndNamesEveryRowItLeavesOut() throws Exception {
        try (RunningApp app = startApp(false)) {
            HttpClient http = HttpClient.newHttpClient();
            String base = app.baseUrl();
            for (String separator : new String[] {";", ",", "\t", "|"}) {
                String csv = """
                    Date;Type;Value;Transaction Currency;Shares;ISIN;Security Name
                    2025-01-15;BUY;1234.56;EUR;10;XFZZZZZZZZZ9;New fund
                    2025-01-16;BUY
                    2025-13-17;BUY;12;EUR;10;XFZZZZZZZZZ9;New fund
                    2025-01-18;BUY;5.00;EUR;1
                    """.replace(";", separator);
                JsonNode res = csvPreview(http, base, "auto", csv);
                assertEquals(1, res.get("items").size(), res.toString());
                assertEquals(1, res.at("/files/0/itemCount").asInt(), "the new security is not a booking: " + res);
                JsonNode problems = res.at("/files/0/problems");
                assertEquals(3, problems.size(), res.toString());
                assertEquals("missing-field 3 value", problems.at("/0/code").asText() + " " + problems.at("/0/line").asInt()
                    + " " + problems.at("/0/field").asText(), res.toString());
                assertEquals("invalid-value 4 date 2025-13-17", problems.at("/1/code").asText() + " " + problems.at("/1/line").asInt()
                    + " " + problems.at("/1/field").asText() + " " + problems.at("/1/value").asText(), res.toString());
                assertEquals("missing-security 5", problems.at("/2/code").asText() + " " + problems.at("/2/line").asInt(), res.toString());
            }

            HttpResponse<String> empty = TestApp.postMultipart(
                http, base + "/api/v1/files/sample/import/csv?dryRun=true", "file", "empty.csv", "text/csv", new byte[0]);
            assertEquals(422, empty.statusCode(), empty.body());
            assertEquals("csv-empty", JSON.readTree(empty.body()).get("code").asText(), empty.body());
        }
    }

    @Test
    void importBooksExactlyTheChosenItems() throws Exception {
        try (RunningApp app = startApp(false)) {
            HttpClient http = HttpClient.newHttpClient();
            String url = app.baseUrl() + "/api/v1/files/sample/import/csv?preset=generic&dryRun=";
            String csv = """
                Date;Type;Value;Transaction Currency;Shares;ISIN;Security Name
                2025-01-15;BUY;100;EUR;10;XFZZZZZZZZZ9;Wanted fund
                2025-01-16;BUY;200;EUR;10;XFYYYYYYYYY8;Unwanted fund
                2025-01-17;DEPOSIT;300;EUR;;;
                2025-01-18;DEPOSIT;400;SEK;;;
                """;
            JsonNode preview = csvPreview(http, app.baseUrl(), "generic", csv);
            assertEquals(4, preview.get("items").size(), preview.toString());
            String buy = preview.at("/items/0/id").asText();
            String deposit = preview.at("/items/2/id").asText();
            String wrongCurrency = preview.at("/items/3/id").asText();
            assertTrue(preview.at("/items/0/importable").asBoolean(), preview.toString());
            // No account in that currency: nobody can pick it, and nothing is booked.
            assertFalse(preview.at("/items/3/importable").asBoolean(), preview.toString());

            for (String bad : new String[] {wrongCurrency, "0-1"}) {
                HttpResponse<String> refused = postCsv(http, url + "false&items=" + buy + "," + bad, csv);
                assertEquals(422, refused.statusCode(), refused.body());
                assertEquals("import-preview-outdated", JSON.readTree(refused.body()).get("code").asText(), refused.body());
            }
            assertEquals(0, JSON.readTree(postCsv(http, url + "false&items=", csv).body()).get("importedCount").asInt());

            JsonNode done = JSON.readTree(postCsv(http, url + "false&items=" + buy, csv).body());
            assertEquals(1, done.get("importedCount").asInt(), done.toString());
            String instruments = http.send(
                HttpRequest.newBuilder(URI.create(app.baseUrl() + "/api/v1/files/sample/instruments?limit=500")).GET().build(),
                HttpResponse.BodyHandlers.ofString()).body();
            assertTrue(instruments.contains("XFZZZZZZZZZ9"), instruments);
            assertFalse(instruments.contains("XFYYYYYYYYY8"), "a security none of the booked items needs: " + instruments);

            // Everything: the booked one is left out as a duplicate, unless it is chosen itself. Ids stay the same.
            JsonNode again = csvPreview(http, app.baseUrl(), "generic", csv);
            assertEquals(buy, again.at("/items/0/id").asText());
            assertTrue(again.at("/items/0/duplicate").asBoolean(), again.toString());
            assertTrue(again.at("/items/0/importable").asBoolean(), again.toString());
            JsonNode both = JSON.readTree(postCsv(http, url + "false&items=" + buy + "," + deposit, csv).body());
            assertEquals(2, both.get("importedCount").asInt(), both.toString());
            JsonNode rest = JSON.readTree(postCsv(http, url + "false", csv).body());
            assertEquals(1, rest.get("importedCount").asInt(), rest.toString());
            assertEquals(2, rest.get("skippedDuplicates").asInt(), rest.toString());
        }
    }

    private static JsonNode change(HttpClient http, String base, String changes) throws Exception {
        HttpResponse<String> res = http.send(HttpRequest.newBuilder(URI.create(base + "/api/v1/files/sample/changes"))
            .header("Content-Type", "application/json")
            .POST(HttpRequest.BodyPublishers.ofString("{\"changes\":[" + changes + "]}")).build(), HttpResponse.BodyHandlers.ofString());
        assertTrue(res.statusCode() < 300, res.body());
        return JSON.readTree(res.body());
    }

    private static JsonNode transactions(HttpClient http, String base) throws Exception {
        return JSON.readTree(http.send(HttpRequest.newBuilder(URI.create(base + "/api/v1/files/sample/transactions?limit=500")).GET().build(),
            HttpResponse.BodyHandlers.ofString()).body());
    }

    @Test
    void importBooksEachCurrencyIntoAnAccountInItAndSaysWhenThereIsNone() throws Exception {
        try (RunningApp app = startApp(false)) {
            HttpClient http = HttpClient.newHttpClient();
            String csv = "Date;Type;Value;Transaction Currency\n2025-01-17;DEPOSIT;300;EUR\n2025-01-18;DEPOSIT;400;SEK\n";
            JsonNode before = csvPreview(http, app.baseUrl(), "generic", csv);
            assertEquals("account", before.at("/items/1/missingTarget").asText(), before.toString());
            assertFalse(before.at("/items/1/importable").asBoolean(), before.toString());
            assertTrue(before.at("/items/0/missingTarget").isNull(), before.toString());
            assertEquals("SEK", before.at("/files/0/accounts/1/currency").asText(), before.toString());
            assertTrue(before.at("/files/0/accounts/1/accountUuid").isNull(), before.toString());

            change(http, app.baseUrl(), """
                {"op":"account.create","input":{"name":"Kronor","currency":"SEK"}},
                {"op":"account.create","input":{"name":"More kronor","currency":"SEK"}}""");
            JsonNode accounts = JSON.readTree(http.send(HttpRequest.newBuilder(URI.create(app.baseUrl() + "/api/v1/files/sample/accounts"))
                .GET().build(), HttpResponse.BodyHandlers.ofString()).body()).get("accounts");
            Map<String, String> uuids = new java.util.HashMap<>();
            for (JsonNode a : accounts) uuids.put(a.get("name").asText(), a.get("uuid").asText());

            JsonNode after = csvPreview(http, app.baseUrl(), "generic", csv);
            assertEquals(uuids.get("Kronor"), after.at("/items/1/accountUuid").asText(), after.toString());
            assertTrue(after.at("/items/1/importable").asBoolean(), after.toString());

            // Chosen for this document; its other currency keeps the default.
            String targets = java.net.URLEncoder.encode("[{\"document\":\"" + after.at("/files/0/document").asText()
                + "\",\"accountUuids\":[\"" + uuids.get("More kronor") + "\"]},{\"bank\":\"Other\",\"accountUuids\":[]}]", StandardCharsets.UTF_8);
            String url = app.baseUrl() + "/api/v1/files/sample/import/csv?preset=generic&dryRun=";
            JsonNode done = JSON.readTree(postCsv(http, url + "false&targets=" + targets, csv).body());
            assertEquals(2, done.get("importedCount").asInt(), done.toString());
            assertEquals(uuids.get("More kronor"), done.at("/items/1/accountUuid").asText(), done.toString());
            assertEquals(after.at("/items/0/accountUuid").asText(), done.at("/items/0/accountUuid").asText(), done.toString());
            assertEquals(uuids.get("More kronor"), done.at("/files/0/accounts/1/accountUuid").asText(), done.toString());

            HttpResponse<String> broken = postCsv(http, url + "true&targets=nonsense", csv);
            assertEquals(400, broken.statusCode(), broken.body());
        }
    }

    @Test
    void importOptionsBookDeliveriesWithdrawDividendsAndLeaveNotesOut() throws Exception {
        try (RunningApp app = startApp(false)) {
            HttpClient http = HttpClient.newHttpClient();
            String csv = """
                Date;Type;Value;Transaction Currency;Shares;ISIN;Security Name;Fees;Note
                2025-01-15;BUY;100;EUR;10;XFZZZZZZZZZ9;Fund;1;Order 1
                2025-02-15;Dividend;7;EUR;10;XFZZZZZZZZZ9;Fund;;Payout 2
                """;
            String url = app.baseUrl() + "/api/v1/files/sample/import/csv?preset=generic&convertToDelivery=true&removeDividends=true"
                + "&importNotes=false&dryRun=";
            JsonNode preview = JSON.readTree(postCsv(http, url + "true", csv).body());
            assertEquals("DELIVERY_INBOUND", preview.at("/items/0/type").asText(), preview.toString());
            assertTrue(preview.at("/items/0/accountUuid").isNull(), preview.toString());
            assertFalse(preview.at("/items/0/portfolioUuid").isNull(), preview.toString());

            JsonNode done = JSON.readTree(postCsv(http, url + "false", csv).body());
            assertEquals(2, done.get("importedCount").asInt(), done.toString());
            java.util.List<String> booked = new java.util.ArrayList<>();
            for (JsonNode t : transactions(http, app.baseUrl()).get("transactions")) {
                String day = t.get("date").asText().substring(0, 10);
                if (day.equals("2025-01-15") || day.equals("2025-02-15")) {
                    booked.add(t.get("type").asText() + " " + t.get("amount").asDouble() + " " + t.path("note").asText(""));
                }
            }
            java.util.Collections.sort(booked);
            assertEquals(3, booked.size(), booked.toString());
            assertTrue(booked.get(0).startsWith("DELIVERY_INBOUND 100.0"), booked.toString());
            assertTrue(booked.get(1).startsWith("DIVIDENDS 7.0"), booked.toString());
            assertTrue(booked.get(2).startsWith("REMOVAL 7.0"), booked.toString());
            assertFalse(booked.toString().contains("Order") || booked.toString().contains("Payout"), booked.toString());

            // The purchase is recognised again, as a delivery and as a purchase.
            JsonNode again = csvPreview(http, app.baseUrl(), "generic", csv);
            assertTrue(again.at("/items/0/duplicate").asBoolean(), again.toString());
            assertTrue(JSON.readTree(postCsv(http, url + "true", csv).body()).at("/items/0/duplicate").asBoolean());
        }
    }

    @Test
    void importBooksOnTheSecurityChosenForAnUnknownOne() throws Exception {
        try (RunningApp app = startApp(false)) {
            HttpClient http = HttpClient.newHttpClient();
            String csv = """
                Date;Type;Value;Transaction Currency;Shares;ISIN;Security Name
                2025-01-15;BUY;100;EUR;10;XFZZZZZZZZZ9;Renamed fund
                2025-02-15;BUY;50;EUR;5;;Fund without ISIN
                """;
            JsonNode preview = csvPreview(http, app.baseUrl(), "generic", csv);
            assertEquals(2, preview.get("newSecurities").size(), preview.toString());
            String key = preview.at("/newSecurities/0/key").asText();
            assertEquals("XFZZZZZZZZZ9", preview.at("/newSecurities/0/isin").asText());
            assertTrue(preview.at("/newSecurities/0/securityUuid").isNull(), preview.toString());
            assertTrue(preview.at("/newSecurities/1/isin").isNull(), preview.toString());
            assertEquals(key, preview.at("/items/0/newSecurityKey").asText());

            JsonNode before = JSON.readTree(http.send(HttpRequest.newBuilder(
                URI.create(app.baseUrl() + "/api/v1/files/sample/instruments")).build(), HttpResponse.BodyHandlers.ofString()).body());
            String uuid = null;
            String foreign = null;
            for (JsonNode i : before.get("instruments")) {
                if ("EUR".equals(i.path("currency").asText())) uuid = i.get("uuid").asText();
                else if (!i.path("currency").asText().isEmpty()) foreign = i.get("uuid").asText();
            }
            String url = app.baseUrl() + "/api/v1/files/sample/import/csv?preset=generic&dryRun=";
            JsonNode assigned = JSON.readTree(postCsv(http, url + "true" + securities(key, uuid), csv).body());
            assertFalse(assigned.at("/items/0/newSecurity").asBoolean(true), assigned.toString());
            assertEquals(key, assigned.at("/items/0/newSecurityKey").asText(), assigned.toString());
            assertEquals(uuid, assigned.at("/newSecurities/0/securityUuid").asText(), assigned.toString());
            assertTrue(assigned.at("/items/1/newSecurity").asBoolean(), assigned.toString());

            // PP refuses a booking whose security is in another currency.
            if (foreign != null) {
                JsonNode wrong = JSON.readTree(postCsv(http, url + "true" + securities(key, foreign), csv).body());
                assertFalse(wrong.at("/items/0/importable").asBoolean(true), wrong.toString());
            }
            assertEquals(422, postCsv(http, url + "true" + securities(key, "nope"), csv).statusCode());
            assertEquals(400, postCsv(http, url + "true&securities=x", csv).statusCode());

            JsonNode done = JSON.readTree(postCsv(http, url + "false" + securities(key, uuid), csv).body());
            assertEquals(2, done.get("importedCount").asInt(), done.toString());
            JsonNode after = JSON.readTree(http.send(HttpRequest.newBuilder(
                URI.create(app.baseUrl() + "/api/v1/files/sample/instruments")).build(), HttpResponse.BodyHandlers.ofString()).body());
            assertEquals(before.get("instruments").size() + 1, after.get("instruments").size(), "only the unassigned one is created");
            assertFalse(after.toString().contains("Renamed fund"));
            assertTrue(csvPreview(http, app.baseUrl(), "generic", csv).at("/items/0/newSecurity").asBoolean(), "the assignment is not stored");
            assertTrue(JSON.readTree(postCsv(http, url + "true" + securities(key, uuid), csv).body()).at("/items/0/duplicate").asBoolean());
        }
    }

    private static String securities(String key, String uuid) {
        return "&securities=" + java.net.URLEncoder.encode("[{\"key\":\"" + key + "\",\"securityUuid\":\"" + uuid + "\"}]",
            StandardCharsets.UTF_8);
    }

    private static HttpResponse<String> template(HttpClient http, String base, String method, String name, String body) throws Exception {
        return http.send(HttpRequest.newBuilder(URI.create(base + "/api/v1/csv-templates" + name)).header("Content-Type", "application/json")
            .method(method, body == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofString(body)).build(),
            HttpResponse.BodyHandlers.ofString());
    }

    @Test
    void aSavedCsvTemplateReadsTheNextFileWithItsHeader() throws Exception {
        String mapping = """
            {"kind":"account-transaction","columns":[{"index":0,"name":"Wann","field":"date","format":"dd.MM.yyyy"},{"index":1,"name":"Was","field":"type"},
             {"index":2,"name":"Wieviel","field":"value"}],"types":[{"value":"Rein","type":"DEPOSIT"},{"value":"Storno","type":null}]}""";
        String csv = "Wann;Was;Wieviel\n15.01.2025;Rein;1.234,50\n16.01.2025;Storno;5,00\n";
        try (RunningApp app = startApp(false)) {
            HttpClient http = HttpClient.newHttpClient();
            String base = app.baseUrl();
            JsonNode before = csvPreview(http, base, "auto", csv);
            assertEquals(0, before.get("items").size(), before.toString());
            assertEquals("value", before.at("/files/0/csv/missing/0").asText(), before.toString());

            String url = base + "/api/v1/files/sample/import/csv?dryRun=true&mapping=";
            JsonNode mapped = JSON.readTree(postCsv(http, url + java.net.URLEncoder.encode(mapping, StandardCharsets.UTF_8), csv).body());
            assertEquals(1234.5, mapped.at("/items/0/amount").asDouble(), mapped.toString());
            assertTrue(mapped.at("/files/0/csv/complete").asBoolean(), mapped.toString());
            assertEquals(400, postCsv(http, url + "x", csv).statusCode());

            assertEquals(200, template(http, base, "PUT", "/My%20bank", mapping).statusCode());
            for (String wrong : new String[] {"{}", "{\"columns\":[{\"index\":0,\"name\":\"Wann\"}]}"}) {
                assertEquals(422, template(http, base, "PUT", "/Other", wrong).statusCode(), wrong);
            }
            assertEquals(422, template(http, base, "PUT", "/Auto", mapping).statusCode());
            assertEquals("{\"templates\":[{\"name\":\"My bank\"}]}", template(http, base, "GET", "", null).body());

            for (String preset : new String[] {"auto", "my%20bank"}) {
                JsonNode found = csvPreview(http, base, preset, csv);
                assertEquals("My bank", found.at("/files/0/csv/template").asText(), found.toString());
                assertEquals(1, found.get("items").size(), found.toString());
                assertTrue(found.at("/files/0/csv/columns/0/formatChosen").asBoolean(), found.toString());
                assertFalse(found.at("/files/0/csv/columns/2/formatChosen").asBoolean(), found.toString());
                assertTrue(found.at("/files/0/csv/complete").asBoolean(), found.toString());
            }
            assertEquals("{\"templates\":[]}", template(http, base, "DELETE", "/My%20bank", null).body());
            assertEquals(0, csvPreview(http, base, "auto", csv).get("items").size());
        }
        try (RunningApp app = startApp(true)) {
            assertEquals(403, template(HttpClient.newHttpClient(), app.baseUrl(), "PUT", "/My%20bank", mapping).statusCode());
        }
    }

    @Test
    void importNamesTheDepotADuplicateIsBookedIn() throws Exception {
        try (RunningApp app = startApp(false)) {
            HttpClient http = HttpClient.newHttpClient();
            JsonNode depots = JSON.readTree(http.send(HttpRequest.newBuilder(
                URI.create(app.baseUrl() + "/api/v1/files/sample/accounts")).build(), HttpResponse.BodyHandlers.ofString()).body());
            String cash = null;
            for (JsonNode a : depots.get("accounts")) if ("EUR".equals(a.get("currency").asText())) cash = a.get("uuid").asText();
            String csv = "Date;Type;Value;Transaction Currency;Shares;ISIN;Security Name\n2025-01-15;BUY;100;EUR;10;XFZZZZZZZZZ9;New fund\n";
            String url = app.baseUrl() + "/api/v1/files/sample/import/csv?preset=generic&accountUuid=" + cash + "&portfolioUuid=";
            String booked = depots.at("/portfolios/0/uuid").asText();
            String other = depots.at("/portfolios/1/uuid").asText();
            JsonNode fresh = JSON.readTree(postCsv(http, url + booked + "&dryRun=false", csv).body());
            assertEquals(1, fresh.get("importedCount").asInt(), fresh.toString());
            assertTrue(fresh.at("/items/0/duplicateOf").isNull(), fresh.toString());

            JsonNode item = JSON.readTree(postCsv(http, url + other + "&dryRun=true", csv).body()).at("/items/0");
            assertTrue(item.get("duplicate").asBoolean(), item.toString());
            assertEquals(other, item.get("portfolioUuid").asText());
            assertEquals(booked, item.at("/duplicateOf/ownerUuid").asText(), item.toString());
            assertEquals(depots.at("/portfolios/0/name").asText(), item.at("/duplicateOf/ownerName").asText());
            assertEquals("2025-01-15", item.at("/duplicateOf/date").asText());
        }
    }

    @Test
    void importTakesAChoiceOfThousandsOfItemsAsFormField() throws Exception {
        try (RunningApp app = startApp(false)) {
            StringBuilder csv = new StringBuilder("Date;Type;Value;Transaction Currency\n");
            for (int i = 0; i < 3000; i++) csv.append("2025-01-15;DEPOSIT;").append(i + 1).append(";EUR\n");
            HttpClient http = HttpClient.newHttpClient();
            JsonNode preview = csvPreview(http, app.baseUrl(), "generic", csv.toString());
            StringBuilder ids = new StringBuilder();
            for (JsonNode item : preview.get("items")) ids.append(ids.isEmpty() ? "" : ",").append(item.get("id").asText());
            String b = "choice";
            String body = "--" + b + "\r\nContent-Disposition: form-data; name=\"items\"\r\n\r\n" + ids
                + "\r\n--" + b + "\r\nContent-Disposition: form-data; name=\"file\"; filename=\"upload.csv\"\r\n\r\n" + csv
                + "\r\n--" + b + "--\r\n";
            HttpResponse<String> res = http.send(HttpRequest.newBuilder(
                    URI.create(app.baseUrl() + "/api/v1/files/sample/import/csv?preset=generic&dryRun=false"))
                .header("Content-Type", "multipart/form-data; boundary=" + b)
                .POST(HttpRequest.BodyPublishers.ofString(body)).build(), HttpResponse.BodyHandlers.ofString());
            assertEquals(201, res.statusCode(), res.body());
            assertEquals(3000, JSON.readTree(res.body()).get("importedCount").asInt());
        }
    }

    private static HttpResponse<String> postCsv(HttpClient http, String url, String csv) throws Exception {
        return TestApp.postMultipart(http, url, "file", "upload.csv", "text/csv", csv.getBytes(StandardCharsets.UTF_8));
    }

    // Text of PP's own ScalableCapital Kauf05 test case, rendered into real PDFs.
    private static final String[] SCALABLE_BUY = {
            "Scalable Capital Bank GmbH \u2022 Seitzstra\u00dfe 8e \u2022 80538 M\u00fcnchen \u2022 Deutschland",
            "XXX",
            "XXX",
            "XXX Datum 30.12.2025",
            "Deutschland Seite 1 / 1",
            "Wertpapierabrechnung",
            "f\u00fcr Kundenauftrag",
            "Typ LIMIT Order SCALJ7ia7RAxG2B",
            "Ausf\u00fchrung 30.12.2025 10:16:29 Gesch\u00e4ft 2137544001",
            "Ausf\u00fchrungsplatz EIX Lagerland Deutschland",
            "Depot XXX Verwahrart Girosammelverwahrung",
            "Typ Wertpapier Anzahl Kurs Betrag",
            "Kauf VanEck Morningstar Developed Markets Dividend Leaders (Dist) 163,00 Stk. 47,895 EUR 7.806,89 EUR",
            "NL0011683594",
            "Ordergeb\u00fchren +0,99 EUR",
            "Belastung 7.807,88 EUR",
            "Der Betrag wird mit dem Verrechnungskonto XXX (Valuta: 02.01.2026) verrechnet.",
            "Bitte \u00fcberpr\u00fcfen Sie die Informationen auf Richtigkeit und melden Sie etwaige Einw\u00e4nde unverz\u00fcglich bei uns.",
            "Verwenden Sie daf\u00fcr den Men\u00fcpunkt Support im Kundenbereich.",
            "Scalable Capital Bank GmbH HRB 217778 Gesch\u00e4ftsf\u00fchrer: Aufsichtsrat: Seite",
            "Seitzstra\u00dfe 8e Amtsgericht M\u00fcnchen Florian Prucker, Martin Krebs, Patrick Olson (Vorsitzender)",
            "80538 M\u00fcnchen USt.-Id. Nr.: DE300434774 Dirk Franzmeyer 1 / 1",
    };

    @Test
    void pdfImportExtractsRealBrokerPdfOutsideOsgiIncludingInvisibleOcrLayer() throws Exception {
        String[] lines = SCALABLE_BUY;
        try (RunningApp app = startApp(false)) {
            HttpClient http = HttpClient.newHttpClient();
            for (boolean ocrLayer : new boolean[] {false, true}) {
                HttpResponse<String> res = TestApp.postMultipart(
                    http, app.baseUrl() + "/api/v1/files/sample/import/pdf?dryRun=true",
                    "files", "kauf.pdf", "application/pdf", renderPdf(lines, ocrLayer));
                assertEquals(200, res.statusCode(), res.body());
                JsonNode json = JSON.readTree(res.body());
                assertEquals(1, json.get("items").size(), "ocrLayer=" + ocrLayer + ": " + res.body());
                JsonNode item = json.get("items").get(0);
                assertEquals("BUY", item.get("type").asText());
                assertEquals("NL0011683594", item.get("isin").asText());
                assertEquals(163.0, item.get("shares").asDouble(), 0.0001);
                assertEquals(7807.88, item.get("amount").asDouble(), 0.001);
                assertTrue(json.get("files").get(0).get("errors").isEmpty(), res.body());
            }
        }
    }

    @Test
    void pdfImportOfAnIdenticalDocumentTwiceBooksItOnceAndCreatesTheSecurityOnce() throws Exception {
        try (RunningApp app = startApp(false)) {
            HttpClient http = HttpClient.newHttpClient();
            byte[] pdf = renderPdf(SCALABLE_BUY, false);
            HttpResponse<String> res = TestApp.postMultipart(
                http, app.baseUrl() + "/api/v1/files/sample/import/pdf?dryRun=false&skipDuplicates=false",
                "files", "application/pdf", java.util.Map.of("kauf-1.pdf", pdf, "kauf-2.pdf", pdf));
            assertEquals(201, res.statusCode(), res.body());
            // The second, byte-identical document is the same booking: marked and skipped even without skipDuplicates.
            JsonNode json = JSON.readTree(res.body());
            assertEquals(1, json.get("importedCount").asInt(), res.body());
            assertEquals(1, json.get("skippedDuplicates").asInt(), res.body());
            JsonNode items = json.get("items");
            assertEquals(2, items.size(), res.body());
            JsonNode first = items.get(0).get("duplicate").asBoolean() ? items.get(1) : items.get(0);
            JsonNode copy = items.get(0).get("duplicate").asBoolean() ? items.get(0) : items.get(1);
            assertFalse(first.get("duplicate").asBoolean(), res.body());
            assertTrue(first.get("sameDocumentAs").isNull(), res.body());
            assertTrue(copy.get("duplicate").asBoolean(), res.body());
            assertEquals(first.get("filename").asText(), copy.get("sameDocumentAs").asText(), res.body());

            HttpResponse<String> instruments = http.send(
                HttpRequest.newBuilder(URI.create(app.baseUrl() + "/api/v1/files/sample/instruments?limit=500")).GET().build(),
                HttpResponse.BodyHandlers.ofString());
            long copies = 0;
            for (JsonNode i : JSON.readTree(instruments.body()).get("instruments")) {
                if ("NL0011683594".equals(i.path("isin").asText())) copies++;
            }
            assertEquals(1, copies, instruments.body());

            // The booking names the uploaded document, not the temporary text file PP read.
            HttpResponse<String> bookings = http.send(
                HttpRequest.newBuilder(URI.create(app.baseUrl() + "/api/v1/files/sample/transactions?limit=500")).GET().build(),
                HttpResponse.BodyHandlers.ofString());
            long named = 0;
            for (JsonNode t : JSON.readTree(bookings.body()).get("transactions")) {
                if ("NL0011683594".equals(t.path("securityIsin").asText())
                    && first.get("filename").asText().equals(t.path("bookingSource").asText())) named++;
            }
            assertEquals(1, named, bookings.body());
        }
    }

    @Test
    void importPreviewNamesNewSecuritiesUntilOneWithTheIsinIsInTheFile() throws Exception {
        try (RunningApp app = startApp(false)) {
            HttpClient http = HttpClient.newHttpClient();
            byte[] pdf = renderPdf(SCALABLE_BUY, false);
            String url = app.baseUrl() + "/api/v1/files/sample/import/pdf?dryRun=true";
            JsonNode before = JSON.readTree(TestApp.postMultipart(http, url, "files", "kauf.pdf", "application/pdf", pdf).body());
            assertTrue(before.at("/items/0/newSecurity").asBoolean(), before.toString());

            HttpResponse<String> created = http.send(
                HttpRequest.newBuilder(URI.create(app.baseUrl() + "/api/v1/files/sample/changes"))
                    .header("Content-Type", "application/json")
                    .POST(HttpRequest.BodyPublishers.ofString("""
                        {"changes":[{"op":"instrument.create",
                          "input":{"name":"Found online","isin":"NL0011683594","currency":"EUR"}}]}"""))
                    .build(), HttpResponse.BodyHandlers.ofString());
            assertTrue(created.statusCode() < 300, created.body());

            JsonNode after = JSON.readTree(TestApp.postMultipart(http, url, "files", "kauf.pdf", "application/pdf", pdf).body());
            assertFalse(after.at("/items/0/newSecurity").asBoolean(true), after.toString());
            assertEquals("Found online", after.at("/items/0/securityName").asText(), after.toString());
        }
    }

    @Test
    void pdfPreviewStreamsOneLinePerDocumentThenTheResult() throws Exception {
        try (RunningApp app = startApp(false)) {
            HttpClient http = HttpClient.newHttpClient();
            HttpResponse<String> res = TestApp.postMultipart(
                http, app.baseUrl() + "/api/v1/files/sample/import/pdf?dryRun=true&stream=true",
                "files", "application/pdf", java.util.Map.of(
                    "kauf.pdf", renderPdf(SCALABLE_BUY, false),
                    "other.pdf", "%PDF-1.4\n%%EOF\n".getBytes(StandardCharsets.UTF_8)));
            assertEquals(200, res.statusCode(), res.body());
            assertTrue(res.headers().firstValue("Content-Type").orElse("").startsWith("application/x-ndjson"));
            String[] lines = res.body().strip().split("\n");
            assertEquals(3, lines.length, res.body());
            java.util.Set<Integer> indexes = new java.util.HashSet<>();
            for (int i = 0; i < 2; i++) {
                JsonNode line = JSON.readTree(lines[i]);
                assertEquals("file", line.get("type").asText());
                assertEquals(2, line.at("/progress/total").asInt());
                assertEquals(i + 1, line.at("/progress/done").asInt());
                indexes.add(line.at("/progress/index").asInt());
            }
            assertEquals(java.util.Set.of(0, 1), indexes);
            JsonNode result = JSON.readTree(lines[2]);
            assertEquals("result", result.get("type").asText());
            assertEquals(1, result.at("/response/items").size(), res.body());
            assertEquals("kauf.pdf", result.at("/response/files/0/filename").asText());
        }
    }

    /** Renders text lines into a PDF; with ocrLayer, adds an invisible, slightly offset copy like Android OCR apps do. */
    private static byte[] renderPdf(String[] lines, boolean ocrLayer) throws Exception {
        try (org.apache.pdfbox.pdmodel.PDDocument doc = new org.apache.pdfbox.pdmodel.PDDocument();
             ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            org.apache.pdfbox.pdmodel.PDPage page = new org.apache.pdfbox.pdmodel.PDPage();
            doc.addPage(page);
            org.apache.pdfbox.pdmodel.font.PDType1Font font = new org.apache.pdfbox.pdmodel.font.PDType1Font(
                org.apache.pdfbox.pdmodel.font.Standard14Fonts.FontName.HELVETICA);
            try (org.apache.pdfbox.pdmodel.PDPageContentStream cs = new org.apache.pdfbox.pdmodel.PDPageContentStream(doc, page)) {
                for (int pass = 0; pass < (ocrLayer ? 2 : 1); pass++) {
                    cs.setRenderingMode(pass == 0
                        ? org.apache.pdfbox.pdmodel.graphics.state.RenderingMode.FILL
                        : org.apache.pdfbox.pdmodel.graphics.state.RenderingMode.NEITHER);
                    for (int i = 0; i < lines.length; i++) {
                        cs.beginText();
                        cs.setFont(font, 8);
                        cs.setHorizontalScaling(pass == 0 ? 100 : 93);
                        cs.newLineAtOffset(40 + pass * 0.7f, 750 - i * 14 - pass * 0.5f);
                        cs.showText(lines[i]);
                        cs.endText();
                    }
                }
            }
            doc.save(out);
            return out.toByteArray();
        }
    }

    @Test
    void v022InstrumentsMetadataEditableAccountingRulesAndPwaCacheControl() throws Exception {
        // Create a minimal static dir to verify Cache-Control headers on SPA/SW/manifest/assets
        Path staticDir = tempDir.resolve("static-dist");
        Files.createDirectories(staticDir.resolve("assets"));
        Files.writeString(staticDir.resolve("index.html"), "<!doctype html><html><body>Folio</body></html>");
        Files.writeString(staticDir.resolve("sw.js"), "// sw");
        Files.writeString(staticDir.resolve("manifest.webmanifest"), "{}");
        Files.writeString(staticDir.resolve("assets/app-abc123.js"), "console.log('ok');");

        Path source = Path.of(System.getProperty("folio.fixtures.dir", "../fixtures"), "sample.xml");
        Files.copy(source, tempDir.resolve("sample.xml"));

        FolioConfig config = new FolioConfig(
            0, tempDir, staticDir, "none", null, Set.of(), Map.of(), false, 7, false, 22, false, 20);
        PortfolioClientAdapter readAdapter = new PortfolioClientAdapter();
        PortfolioWriteAdapter writeAdapter = new PortfolioWriteAdapter();
        PersistenceService persistence = new PersistenceService(readAdapter, false, 7, 20);
        try (PortfolioRegistry registry = new PortfolioRegistry(tempDir, readAdapter, Map.of());
             QuoteUpdateService quotes = new QuoteUpdateService(registry, readAdapter, persistence, false, 22, false)) {
            registry.start();
            CalculationService calc = new CalculationService(registry, readAdapter);
            AuditLogService audit = new AuditLogService(tempDir);
            AccountingRulesService rules = new AccountingRulesService(tempDir);
            WriteService ws = new WriteService(config, registry, readAdapter, writeAdapter, persistence, calc, audit, rules);
            try (FolioServer server = new FolioServer(config, registry, calc, quotes, ws, null, rules)) {
                int port = server.start(0);
                String base = "http://127.0.0.1:" + port;
                HttpClient http = HttpClient.newHttpClient();

                // 1. PWA Cache-Control headers
                for (String p : new String[] { "/", "/index.html", "/sw.js", "/manifest.webmanifest", "/holdings" }) {
                    HttpResponse<String> r = http.send(
                        HttpRequest.newBuilder(URI.create(base + p)).GET().build(),
                        HttpResponse.BodyHandlers.ofString());
                    assertEquals(200, r.statusCode(), "Expected 200 for " + p);
                    String cc = r.headers().firstValue("Cache-Control").orElse("");
                    assertTrue(cc.contains("no-store"), "Expected no-store Cache-Control on " + p + ", got: " + cc);
                }
                HttpResponse<String> assetRes = http.send(
                    HttpRequest.newBuilder(URI.create(base + "/assets/app-abc123.js")).GET().build(),
                    HttpResponse.BodyHandlers.ofString());
                assertEquals(200, assetRes.statusCode());
                assertTrue(assetRes.headers().firstValue("Cache-Control").orElse("").contains("immutable"));

                // 2. GET /instruments metadata
                JsonNode instList = JSON.readTree(http.send(
                    HttpRequest.newBuilder(URI.create(base + "/api/v1/files/sample/instruments")).GET().build(),
                    HttpResponse.BodyHandlers.ofString()).body());
                assertTrue(instList.get("instruments").size() >= 10);
                boolean anyHasTaxonomy = false;
                for (JsonNode inst : instList.get("instruments")) {
                    if (inst.get("taxonomies").size() > 0) {
                        anyHasTaxonomy = true;
                        assertNotNull(inst.get("taxonomies").get(0).get("taxonomyName").asText());
                        assertNotNull(inst.get("taxonomies").get(0).get("categoryPath").asText());
                    }
                }
                assertTrue(anyHasTaxonomy, "Sample instruments should report taxonomy paths");

                // 3. GET starter template (custom=false) -> PUT custom rules (custom=true) -> Audit entry
                JsonNode starter = JSON.readTree(http.send(
                    HttpRequest.newBuilder(URI.create(base + "/api/v1/files/sample/accounting-rules")).GET().build(),
                    HttpResponse.BodyHandlers.ofString()).body());
                assertFalse(starter.get("custom").asBoolean());
                assertEquals("default", starter.get("source").asText());
                assertTrue(starter.get("content").asText().contains("## 10. Reconciliation Tolerances"));

                HttpResponse<String> putRes = http.send(
                    HttpRequest.newBuilder(URI.create(base + "/api/v1/files/sample/accounting-rules"))
                        .header("Content-Type", "application/json")
                        .PUT(HttpRequest.BodyPublishers.ofString("{\"content\":\"# My Rules\\n- Book BUY/SELL\",\"scope\":\"file\"}"))
                        .build(),
                    HttpResponse.BodyHandlers.ofString());
                assertEquals(200, putRes.statusCode(), putRes.body());
                JsonNode putJson = JSON.readTree(putRes.body());
                assertTrue(putJson.get("custom").asBoolean());
                assertEquals("file", putJson.get("source").asText());
                assertEquals("# My Rules\n- Book BUY/SELL", putJson.get("content").asText());

                JsonNode auditRes = JSON.readTree(http.send(
                    HttpRequest.newBuilder(URI.create(base + "/api/v1/files/sample/audit")).GET().build(),
                    HttpResponse.BodyHandlers.ofString()).body());
                assertEquals("ACCOUNTING_RULES_UPDATED", auditRes.get("entries").get(0).get("action").asText());
            }
        }
    }

    @Test
    void v023LocalizedStarterTemplatesAndTaxonomyAssignmentApi() throws Exception {
        try (RunningApp app = startApp(false)) {
            HttpClient http = HttpClient.newHttpClient();
            String base = app.baseUrl();

            // 1. Localized starter templates (?lang=de vs ?lang=en) without writing to disk
            JsonNode deStarter = JSON.readTree(http.send(
                HttpRequest.newBuilder(URI.create(base + "/api/v1/files/sample/accounting-rules?lang=de")).GET().build(),
                HttpResponse.BodyHandlers.ofString()).body());
            assertFalse(deStarter.get("custom").asBoolean());
            assertTrue(deStarter.get("content").asText().contains("Buchungsregeln (Startvorlage)"));
            assertFalse(Files.exists(tempDir.resolve("sample.accounting.md")), "GET starter must not write to disk");

            JsonNode enStarter = JSON.readTree(http.send(
                HttpRequest.newBuilder(URI.create(base + "/api/v1/files/sample/accounting-rules?lang=en")).GET().build(),
                HttpResponse.BodyHandlers.ofString()).body());
            assertFalse(enStarter.get("custom").asBoolean());
            assertTrue(enStarter.get("content").asText().contains("Portfolio Accounting Rules (Starter Template)"));

            // 2. PUT /instruments/{uuid}/taxonomies dryRun -> commit -> weight validation -> readOnly 403
            JsonNode taxes = JSON.readTree(http.send(
                HttpRequest.newBuilder(URI.create(base + "/api/v1/files/sample/taxonomies")).GET().build(),
                HttpResponse.BodyHandlers.ofString()).body());
            String taxId = taxes.get("taxonomies").get(0).get("id").asText();
            String catId = taxes.get("taxonomies").get(0).get("categories").get(0).get("id").asText();
            JsonNode insts = JSON.readTree(http.send(
                HttpRequest.newBuilder(URI.create(base + "/api/v1/files/sample/instruments")).GET().build(),
                HttpResponse.BodyHandlers.ofString()).body());
            String secUuid = insts.get("instruments").get(0).get("uuid").asText();

            String payload = """
                {"dryRun":true,"assignments":[{"taxonomyId":"%s","categoryId":"%s","weight":10000}]}
                """.formatted(taxId, catId);
            HttpResponse<String> dryRes = http.send(
                HttpRequest.newBuilder(URI.create(base + "/api/v1/files/sample/instruments/" + secUuid + "/taxonomies"))
                    .header("Content-Type", "application/json")
                    .PUT(HttpRequest.BodyPublishers.ofString(payload)).build(),
                HttpResponse.BodyHandlers.ofString());
            assertEquals(200, dryRes.statusCode(), dryRes.body());
            assertTrue(JSON.readTree(dryRes.body()).get("dryRun").asBoolean());
            assertTrue(JSON.readTree(dryRes.body()).get("backupId").isNull());

            // Invalid weight > 10000 -> 422
            String badWeight = """
                {"assignments":[{"taxonomyId":"%s","categoryId":"%s","weight":15000}]}
                """.formatted(taxId, catId);
            HttpResponse<String> badRes = http.send(
                HttpRequest.newBuilder(URI.create(base + "/api/v1/files/sample/instruments/" + secUuid + "/taxonomies"))
                    .header("Content-Type", "application/json")
                    .PUT(HttpRequest.BodyPublishers.ofString(badWeight)).build(),
                HttpResponse.BodyHandlers.ofString());
            assertEquals(422, badRes.statusCode());

            // Real commit -> 200 with backupId + TAXONOMY_ASSIGNED audit entry
            String commitPayload = """
                {"dryRun":false,"source":"test-classify","assignments":[{"taxonomyId":"%s","categoryId":"%s"}]}
                """.formatted(taxId, catId);
            HttpResponse<String> commitRes = http.send(
                HttpRequest.newBuilder(URI.create(base + "/api/v1/files/sample/instruments/" + secUuid + "/taxonomies"))
                    .header("Content-Type", "application/json")
                    .PUT(HttpRequest.BodyPublishers.ofString(commitPayload)).build(),
                HttpResponse.BodyHandlers.ofString());
            assertEquals(200, commitRes.statusCode(), commitRes.body());
            JsonNode commitJson = JSON.readTree(commitRes.body());
            assertFalse(commitJson.get("dryRun").asBoolean());
            assertNotNull(commitJson.get("backupId").asText());

            JsonNode audit = JSON.readTree(http.send(
                HttpRequest.newBuilder(URI.create(base + "/api/v1/files/sample/audit")).GET().build(),
                HttpResponse.BodyHandlers.ofString()).body());
            assertEquals("TAXONOMY_ASSIGNED", audit.get("entries").get(0).get("action").asText());
        }

        // Verify readOnly blocks PUT /taxonomies with 403
        try (RunningApp roApp = startApp(true)) {
            HttpClient http = HttpClient.newHttpClient();
            HttpResponse<String> roRes = http.send(
                HttpRequest.newBuilder(URI.create(roApp.baseUrl() + "/api/v1/files/sample/instruments/any/taxonomies"))
                    .header("Content-Type", "application/json")
                    .PUT(HttpRequest.BodyPublishers.ofString("{\"assignments\":[]}")).build(),
                HttpResponse.BodyHandlers.ofString());
            assertEquals(403, roRes.statusCode());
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
}
