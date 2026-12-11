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
import dev.folio.service.PersistenceService;
import dev.folio.service.PortfolioRegistry;
import dev.folio.service.QuoteUpdateService;
import dev.folio.service.ServiceExceptions.InvalidQueryException;
import dev.folio.service.WriteService;
import java.net.URI;
import java.net.http.HttpClient;
import name.abuchen.portfolio.model.Client;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Map;
import java.util.Set;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

class WriteApiAndSafetyTest {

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
        PortfolioWriteAdapter writeAdapter = new PortfolioWriteAdapter(readAdapter);
        PersistenceService persistence = new PersistenceService(readAdapter, false, 7, 20);
        PortfolioRegistry registry = new PortfolioRegistry(tempDir, readAdapter, Map.of());
        registry.start();
        CalculationService calc = new CalculationService(registry, readAdapter);
        QuoteUpdateService quotes = new QuoteUpdateService(registry, readAdapter, persistence, false, 22);
        AuditLogService audit = new AuditLogService(tempDir);
        AccountingRulesService rules = new AccountingRulesService(tempDir);
        WriteService writeService = new WriteService(
            config, registry, readAdapter, writeAdapter, persistence, calc, audit, rules);
        FolioServer server = new FolioServer(config, registry, calc, quotes, writeService);
        int port = server.start(0);
        return new RunningApp(server, registry, quotes, "http://127.0.0.1:" + port);
    }

    @Test
    void endToEndWriteDryRunAtomicRollbackIdempotencyDeleteBackupRestoreAndAudit() throws Exception {
        try (RunningApp app = startApp(false)) {
            HttpClient http = HttpClient.newHttpClient();
            String base = app.baseUrl();

            // Discover real depot, cash account, and security UUIDs from sample.xml
            JsonNode accounts = getJson(http, base + "/api/v1/files/sample/accounts", 200);
            String portfolioUuid = accounts.get("portfolios").get(0).get("uuid").asText();
            String accountUuid = accounts.get("portfolios").get(0).get("referenceAccountUuid").asText();
            double initialCash = findAccountBalance(accounts, accountUuid);

            JsonNode holdingsBefore = getJson(http, base + "/api/v1/files/sample/holdings", 200);
            String securityUuid = holdingsBefore.get("holdings").get(0).get("securityUuid").asText();
            double initialShares = holdingsBefore.get("holdings").get(0).get("shares").asDouble();
            int initialTxCount = getJson(http, base + "/api/v1/files/sample/transactions?limit=1", 200)
                .get("totalCount").asInt();

            // 1. Dry-run: zero side effects
            String buyPayload = """
                {
                  "skipDuplicates": true,
                  "source": "test-sync",
                  "transactions": [
                    {
                      "type": "BUY",
                      "date": "2026-03-15",
                      "amount": 500.00,
                      "currency": "EUR",
                      "shares": 5.0,
                      "fees": 2.50,
                      "securityUuid": "%s",
                      "portfolioUuid": "%s",
                      "accountUuid": "%s",
                      "externalId": "broker:buy-001",
                      "note": "Test buy"
                    }
                  ]
                }
                """.formatted(securityUuid, portfolioUuid, accountUuid);

            JsonNode dryRes = postJson(http, base + "/api/v1/files/sample/transactions?dryRun=true", buyPayload, 200);
            assertTrue(dryRes.get("dryRun").asBoolean());
            assertTrue(dryRes.get("backupId").isNull());
            assertEquals(1, dryRes.get("created").size());
            assertEquals(1L, app.registry().require("sample").revision(), "Dry-run must not bump revision");
            assertEquals(0, getJson(http, base + "/api/v1/files/sample/backups", 200).get("backups").size());
            assertEquals(0, getJson(http, base + "/api/v1/files/sample/audit", 200).get("entries").size());

            // 2. All-or-nothing rollback on 1 invalid item in batch
            String badBatch = """
                {
                  "transactions": [
                    {
                      "type": "DEPOSIT",
                      "date": "2026-03-14",
                      "amount": 100.00,
                      "currency": "EUR",
                      "accountUuid": "%s",
                      "externalId": "broker:dep-rollback"
                    },
                    {
                      "type": "BUY",
                      "date": "2026-03-15",
                      "amount": 200.00,
                      "currency": "EUR",
                      "shares": 2.0,
                      "securityUuid": "non-existent-uuid",
                      "portfolioUuid": "%s",
                      "accountUuid": "%s"
                    }
                  ]
                }
                """.formatted(accountUuid, portfolioUuid, accountUuid);
            HttpResponse<String> badRes = sendPost(http, base + "/api/v1/files/sample/transactions", badBatch);
            assertEquals(422, badRes.statusCode());
            assertTrue(badRes.headers().firstValue("Content-Type").orElse("").contains("application/problem+json"));
            assertEquals(initialTxCount, getJson(http, base + "/api/v1/files/sample/transactions?limit=1", 200)
                .get("totalCount").asInt(), "Failed batch must leave transaction count unchanged");
            assertEquals(0, getJson(http, base + "/api/v1/files/sample/backups", 200).get("backups").size());

            // 3. Real BUY commit -> counter-account cash delta + shares delta + [ref:...] + 1 Pre-Write Snapshot
            JsonNode commitRes = postJson(http, base + "/api/v1/files/sample/transactions", buyPayload, 201);
            assertFalse(commitRes.get("dryRun").asBoolean());
            String firstBackupId = commitRes.get("backupId").asText();
            assertNotNull(firstBackupId);
            String createdBuyUuid = commitRes.get("created").get(0).get("uuid").asText();

            // Verify cash decreased by 500 and shares increased by +5
            double cashAfterBuy = findAccountBalance(getJson(http, base + "/api/v1/files/sample/accounts", 200), accountUuid);
            assertEquals(initialCash - 500.0, cashAfterBuy, 0.01, "BUY must debit counter cash account by 500 EUR");
            JsonNode holdingsAfterBuy = getJson(http, base + "/api/v1/files/sample/holdings", 200);
            double sharesAfterBuy = findSecurityShares(holdingsAfterBuy, securityUuid);
            assertEquals(initialShares + 5.0, sharesAfterBuy, 0.0001, "BUY must credit portfolio by +5 shares");

            // Verify portable [ref:broker:buy-001] persisted in XML on disk
            assertTrue(Files.readString(tempDir.resolve("sample.xml")).contains("[ref:broker:buy-001]"));

            // 4. Idempotency: re-submitting same externalId with skipDuplicates=true skips cleanly
            JsonNode skipRes = postJson(http, base + "/api/v1/files/sample/transactions", buyPayload, 201);
            assertEquals(0, skipRes.get("created").size());
            assertEquals(1, skipRes.get("skippedDuplicates").size());
            assertTrue(skipRes.get("backupId").isNull(), "No-op duplicate skip must not create backup");

            // Re-submitting same externalId with skipDuplicates=false -> 409 Conflict
            String strictDupPayload = buyPayload.replace("\"skipDuplicates\": true", "\"skipDuplicates\": false");
            HttpResponse<String> dupRes = sendPost(http, base + "/api/v1/files/sample/transactions", strictDupPayload);
            assertEquals(409, dupRes.statusCode());

            // 5. DELETE transaction -> cleans up coupled CrossEntry and restores cash & shares
            HttpResponse<String> delRes = http.send(
                HttpRequest.newBuilder(URI.create(base + "/api/v1/files/sample/transactions/" + createdBuyUuid))
                    .DELETE().build(),
                HttpResponse.BodyHandlers.ofString());
            assertEquals(200, delRes.statusCode());
            JsonNode delJson = JSON.readTree(delRes.body());
            assertTrue(delJson.get("deletedCrossEntry").asBoolean());
            assertEquals(initialCash, findAccountBalance(
                getJson(http, base + "/api/v1/files/sample/accounts", 200), accountUuid), 0.01);
            assertEquals(initialShares, findSecurityShares(
                getJson(http, base + "/api/v1/files/sample/holdings", 200), securityUuid), 0.0001);

            // 6. POST & PATCH /instruments + duplicate ISIN 409
            String createInstPayload = """
                {
                  "name": "Test World ETF",
                  "isin": "IE00TEST00001",
                  "ticker": "TWLD.DE",
                  "currency": "EUR",
                  "feed": "MANUAL",
                  "fetchQuotes": false,
                  "source": "test-sync"
                }
                """;
            JsonNode instRes = postJson(http, base + "/api/v1/files/sample/instruments", createInstPayload, 201);
            String newSecUuid = instRes.get("security").get("uuid").asText();
            assertEquals("Test World ETF", instRes.get("security").get("name").asText());

            // Duplicate ISIN -> 409
            assertEquals(409, sendPost(http, base + "/api/v1/files/sample/instruments", createInstPayload).statusCode());

            // PATCH instrument
            HttpResponse<String> patchRes = http.send(
                HttpRequest.newBuilder(URI.create(base + "/api/v1/files/sample/instruments/" + newSecUuid))
                    .header("Content-Type", "application/json")
                    .method("PATCH", HttpRequest.BodyPublishers.ofString("{\"name\":\"Renamed World ETF\",\"note\":\"Updated\"}"))
                    .build(),
                HttpResponse.BodyHandlers.ofString());
            assertEquals(200, patchRes.statusCode());
            assertEquals("Renamed World ETF", JSON.readTree(patchRes.body()).get("security").get("name").asText());

            // 7. Backups list, path traversal rejection, and Restore
            JsonNode backups = getJson(http, base + "/api/v1/files/sample/backups", 200);
            assertTrue(backups.get("backups").size() >= 3);
            assertThrows(InvalidQueryException.class, () -> PersistenceService.validateBackupId("../sample.xml"));
            assertThrows(InvalidQueryException.class, () -> PersistenceService.validateBackupId("foo/bar.xml"));

            // Restore first Pre-Write Snapshot (from before BUY, before Test World ETF)
            JsonNode restoreRes = postJson(
                http, base + "/api/v1/files/sample/backups/" + firstBackupId + "/restore", "{}", 200);
            assertEquals(firstBackupId, restoreRes.get("restoredBackupId").asText());
            assertNotNull(restoreRes.get("preRestoreBackupId").asText());
            // Verify Test World ETF is gone after restore
            HttpResponse<String> goneSec = http.send(
                HttpRequest.newBuilder(URI.create(base + "/api/v1/files/sample/instruments/" + newSecUuid)).GET().build(),
                HttpResponse.BodyHandlers.ofString());
            assertEquals(404, goneSec.statusCode());

            // 8. Audit log recorded all structural mutations newest-first
            JsonNode audit = getJson(http, base + "/api/v1/files/sample/audit?limit=10", 200);
            assertTrue(audit.get("entries").size() >= 5);
            assertEquals("BACKUP_RESTORED", audit.get("entries").get(0).get("action").asText());
        }
    }

    @Test
    void patchAccountTogglesRetiredFlagPersistsAndAudits() throws Exception {
        try (RunningApp app = startApp(false)) {
            HttpClient http = HttpClient.newHttpClient();
            String base = app.baseUrl();
            JsonNode accounts = getJson(http, base + "/api/v1/files/sample/accounts", 200);
            String depotUuid = accounts.get("portfolios").get(0).get("uuid").asText();
            assertFalse(accounts.get("portfolios").get(0).get("retired").asBoolean());

            HttpResponse<String> res = sendPatch(http, base + "/api/v1/files/sample/accounts/" + depotUuid,
                "{\"retired\":true,\"source\":\"web-ui\"}");
            assertEquals(200, res.statusCode());
            JsonNode body = JSON.readTree(res.body());
            assertEquals("PORTFOLIO", body.get("kind").asText());
            assertTrue(body.get("retired").asBoolean());
            assertFalse(body.get("backupId").asText().isBlank());

            // Visible through the API (cache invalidated) and saved to disk.
            JsonNode after = getJson(http, base + "/api/v1/files/sample/accounts", 200);
            assertTrue(after.get("portfolios").get(0).get("retired").asBoolean());
            JsonNode ledger = getJson(http, base + "/api/v1/files/sample/accounts/" + depotUuid + "/ledger", 200);
            assertTrue(ledger.get("retired").asBoolean());
            Client reloaded = new PortfolioClientAdapter().load(tempDir.resolve("sample.xml"), null);
            assertTrue(reloaded.getPortfolios().stream()
                .filter(p -> p.getUUID().equals(depotUuid)).findFirst().orElseThrow().isRetired());

            JsonNode audit = getJson(http, base + "/api/v1/files/sample/audit?limit=1", 200);
            assertEquals("ACCOUNT_UPDATED", audit.get("entries").get(0).get("action").asText());

            assertEquals(200, sendPatch(http, base + "/api/v1/files/sample/accounts/" + depotUuid,
                "{\"retired\":false}").statusCode());
            assertFalse(getJson(http, base + "/api/v1/files/sample/accounts", 200)
                .get("portfolios").get(0).get("retired").asBoolean());

            assertEquals(404, sendPatch(http, base + "/api/v1/files/sample/accounts/no-such-uuid",
                "{\"retired\":true}").statusCode());
            assertEquals(422, sendPatch(http, base + "/api/v1/files/sample/accounts/" + depotUuid, "{}").statusCode());
        }
    }

    private static HttpResponse<String> sendPatch(HttpClient http, String url, String body) throws Exception {
        return http.send(
            HttpRequest.newBuilder(URI.create(url))
                .header("Content-Type", "application/json")
                .method("PATCH", HttpRequest.BodyPublishers.ofString(body))
                .build(),
            HttpResponse.BodyHandlers.ofString());
    }

    @Test
    void reconcileMatchesAndDetectsDiscrepancies() throws Exception {
        try (RunningApp app = startApp(false)) {
            HttpClient http = HttpClient.newHttpClient();
            String base = app.baseUrl();

            JsonNode accounts = getJson(http, base + "/api/v1/files/sample/accounts", 200);
            String accountUuid = accounts.get("accounts").get(0).get("uuid").asText();
            double balance = accounts.get("accounts").get(0).get("balance").asDouble();

            JsonNode holdings = getJson(http, base + "/api/v1/files/sample/holdings", 200);
            StringBuilder holdingsJson = new StringBuilder("[");
            for (int i = 0; i < holdings.get("holdings").size(); i++) {
                JsonNode h = holdings.get("holdings").get(i);
                if (i > 0) holdingsJson.append(",");
                String isin = h.get("isin").isNull() ? "" : h.get("isin").asText();
                String ticker = h.get("ticker").isNull() ? "" : h.get("ticker").asText();
                holdingsJson.append(String.format(
                    "{\"isin\":%s,\"ticker\":%s,\"shares\":%s}",
                    isin.isEmpty() ? "null" : "\"" + isin + "\"",
                    ticker.isEmpty() ? "null" : "\"" + ticker + "\"",
                    h.get("shares").asDouble()
                ));
            }
            holdingsJson.append("]");

            String exactReq = """
                {
                  "holdings": %s,
                  "cashBalances": [{"accountUuid": "%s", "balance": %s}]
                }
                """.formatted(holdingsJson, accountUuid, balance);

            JsonNode exactRes = postJson(http, base + "/api/v1/files/sample/reconcile", exactReq, 200);
            assertTrue(exactRes.get("reconciled").asBoolean(), "Exact broker figures should reconcile");
            assertEquals(holdings.get("holdings").size(), exactRes.get("holdingMatches").size());
            assertEquals(1, exactRes.get("cashMatches").size());

            // Discrepancy check: wrong cash (+25 EUR) and extra broker holding missing in Folio
            String mismatchReq = """
                {
                  "holdings": [{"isin": "IE00MISSING99", "shares": 10.0}],
                  "cashBalances": [{"accountUuid": "%s", "balance": %s}]
                }
                """.formatted(accountUuid, balance + 25.0);
            JsonNode mismatchRes = postJson(http, base + "/api/v1/files/sample/reconcile", mismatchReq, 200);
            assertFalse(mismatchRes.get("reconciled").asBoolean());
            assertEquals(1, mismatchRes.get("missingInFolio").size());
            assertTrue(mismatchRes.get("missingAtBroker").size() > 0);
            assertEquals(1, mismatchRes.get("cashDiscrepancies").size());
            assertEquals(25.0, mismatchRes.get("cashDiscrepancies").get(0).get("diff").asDouble(), 0.01);
        }
    }

    @Test
    void readOnlyModeBlocksAllMutatingEndpointsAndAccountingRulesResolveHierarchy() throws Exception {
        try (RunningApp app = startApp(true)) {
            HttpClient http = HttpClient.newHttpClient();
            String base = app.baseUrl();

            // Mutating endpoints -> 403 read-only
            HttpResponse<String> postTx = sendPost(http, base + "/api/v1/files/sample/transactions",
                "{\"transactions\":[]}");
            assertEquals(403, postTx.statusCode());
            assertTrue(postTx.body().contains("read-only"));

            HttpResponse<String> delTx = http.send(
                HttpRequest.newBuilder(URI.create(base + "/api/v1/files/sample/transactions/any-uuid")).DELETE().build(),
                HttpResponse.BodyHandlers.ofString());
            assertEquals(403, delTx.statusCode());

            HttpResponse<String> postInst = sendPost(http, base + "/api/v1/files/sample/instruments",
                "{\"name\":\"Blocked ETF\"}");
            assertEquals(403, postInst.statusCode());

            HttpResponse<String> quoteRefresh = sendPost(http, base + "/api/v1/files/sample/quotes/refresh", "{}");
            assertEquals(403, quoteRefresh.statusCode());

            HttpResponse<String> restore = sendPost(http, base + "/api/v1/files/sample/backups/foo.xml/restore", "{}");
            assertEquals(403, restore.statusCode());

            // Read & accounting-rules hierarchy still work
            JsonNode defRules = getJson(http, base + "/api/v1/files/sample/accounting-rules", 200);
            assertEquals("default", defRules.get("source").asText());
            assertTrue(defRules.get("markdown").asText().contains("BuySellEntry"));

            Files.writeString(tempDir.resolve("accounting-rules.md"), "# Global Custom Rules");
            JsonNode globalRules = getJson(http, base + "/api/v1/files/sample/accounting-rules", 200);
            assertEquals("global", globalRules.get("source").asText());

            Files.writeString(tempDir.resolve("sample.accounting.md"), "# Sample File Rules");
            JsonNode fileRules = getJson(http, base + "/api/v1/files/sample/accounting-rules", 200);
            assertEquals("file", fileRules.get("source").asText());
            assertEquals("# Sample File Rules", fileRules.get("markdown").asText());
        }
    }

    private static double findAccountBalance(JsonNode accounts, String uuid) {
        for (JsonNode a : accounts.get("accounts")) {
            if (uuid.equals(a.get("uuid").asText())) {
                return a.get("balance").asDouble();
            }
        }
        throw new AssertionError("Account not found: " + uuid);
    }

    private static double findSecurityShares(JsonNode holdings, String secUuid) {
        for (JsonNode h : holdings.get("holdings")) {
            if (secUuid.equals(h.get("securityUuid").asText())) {
                return h.get("shares").asDouble();
            }
        }
        return 0.0;
    }

    private static JsonNode getJson(HttpClient http, String url, int expectedStatus) throws Exception {
        HttpResponse<String> res = http.send(
            HttpRequest.newBuilder(URI.create(url)).GET().build(),
            HttpResponse.BodyHandlers.ofString());
        assertEquals(expectedStatus, res.statusCode(), "GET " + url + " -> " + res.body());
        return JSON.readTree(res.body());
    }

    private static HttpResponse<String> sendPost(HttpClient http, String url, String body) throws Exception {
        return http.send(
            HttpRequest.newBuilder(URI.create(url))
                .header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(body))
                .build(),
            HttpResponse.BodyHandlers.ofString());
    }

    private static JsonNode postJson(HttpClient http, String url, String body, int expectedStatus) throws Exception {
        HttpResponse<String> res = sendPost(http, url, body);
        assertEquals(expectedStatus, res.statusCode(), "POST " + url + " -> " + res.body());
        return JSON.readTree(res.body());
    }
}
