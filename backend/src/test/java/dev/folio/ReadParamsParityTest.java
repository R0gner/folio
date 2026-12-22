package dev.folio;

import static org.junit.jupiter.api.Assertions.*;

import com.fasterxml.jackson.databind.JsonNode;
import java.nio.file.Path;
import java.util.HashSet;
import java.util.Set;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/** Read parameters: REST and MCP reject the same bad input with the same message, never rewrite it. */
class ReadParamsParityTest {

    @TempDir
    Path tempDir;

    private static void assertBadRequest(TestApp app, String path, String expectedDetail) throws Exception {
        JsonNode problem = app.json("GET", path, null, 400);
        assertTrue(problem.path("detail").asText().contains(expectedDetail), path + " -> " + problem);
    }

    @Test
    void unknownCurrencyIsRejectedOnRestAndMcp() throws Exception {
        try (TestApp app = TestApp.start(tempDir)) {
            for (String code : new String[] { "ZZZ", "XXX", "QQQ" }) {
                JsonNode problem = app.json("GET", "/api/v1/files/sample/overview?currency=" + code, null, 400);
                assertEquals("currency-unknown", problem.path("code").asText(), problem.toString());
                assertEquals(code, problem.path("params").path("currency").asText());
                assertBadRequest(app, "/api/v1/files/sample/accounts?currency=" + code, "Unknown currency code");
                assertTrue(app.toolError("folio_get_overview", "{\"fileId\":\"sample\",\"currency\":\"" + code + "\"}")
                    .contains("Unknown currency code: " + code));
            }
            assertBadRequest(app, "/api/v1/files/sample/transactions?currency=ABCD", "Invalid ISO-4217");
            assertTrue(app.toolError("folio_list_transactions", "{\"fileId\":\"sample\",\"currency\":\"ABCD\"}")
                .contains("Invalid ISO-4217"));
            assertTrue(app.toolError("folio_get_performance", "{\"fileId\":\"sample\",\"currency\":\"XX\"}")
                .contains("Invalid ISO-4217"));

            assertEquals("USD", app.get("/api/v1/files/sample/overview?currency=usd").get("currency").asText());
            assertEquals("GBX", app.tool("folio_list_accounts", "{\"fileId\":\"sample\",\"currency\":\"GBX\"}")
                .get("currency").asText(), "PP's pence units are currencies too");
        }
    }

    @Test
    void invertedRangeIsRejectedInsteadOfRewritten() throws Exception {
        try (TestApp app = TestApp.start(tempDir)) {
            for (String endpoint : new String[] { "overview", "performance", "performance/calculation", "performance/monthly",
                    "performance/contributors", "performance/securities", "performance/risk", "performance/wealth", "dividends", "transactions" }) {
                assertBadRequest(app, "/api/v1/files/sample/" + endpoint + "?from=2024-12-31&to=2024-01-01",
                    "'from' (2024-12-31) must not be after 'to' (2024-01-01)");
            }
            for (String tool : new String[] { "folio_get_overview", "folio_get_performance", "folio_get_performance_calculation", "folio_get_monthly_returns",
                    "folio_list_contributors", "folio_list_security_performance", "folio_get_risk", "folio_get_wealth", "folio_list_dividends", "folio_list_transactions" }) {
                assertTrue(app.toolError(tool, "{\"fileId\":\"sample\",\"from\":\"2025-01-01\",\"to\":\"2024-01-01\"}")
                    .contains("must not be after"), tool);
            }
            JsonNode oneDay = app.get("/api/v1/files/sample/dividends?from=2024-01-01&to=2024-01-01");
            assertEquals("2024-01-01", oneDay.get("from").asText());
            assertEquals("2024-01-01", oneDay.get("to").asText());

            assertTrue(app.toolError("folio_list_accounts", "{\"fileId\":\"sample\",\"asOf\":\"garbage\"}")
                .contains("Invalid ISO date for 'asOf': garbage (expected YYYY-MM-DD)"));
        }
    }

    @Test
    void theAmountToInvestIsCheckedOnRestAndMcp() throws Exception {
        try (TestApp app = TestApp.start(tempDir)) {
            String id = app.get("/api/v1/files/sample/taxonomies").path("taxonomies").get(0).path("id").asText();
            String path = "/api/v1/files/sample/taxonomies/" + id + "/rebalancing?amountToInvest=";
            String args = "{\"fileId\":\"sample\",\"taxonomyId\":\"" + id + "\",\"amountToInvest\":";
            for (String[] bad : new String[][] { { "1.005", "more than 2 decimals" }, { "1e13", "must be between" }, { "1,5", "Invalid amount" },
                    { "NaN", "Invalid amount" } }) {
                assertBadRequest(app, path + bad[0], bad[1]);
                assertTrue(app.toolError("folio_get_rebalancing", args + "\"" + bad[0] + "\"}").contains(bad[1]), bad[0]);
            }
            JsonNode rest = app.get(path + "-1500.50");
            assertEquals(-1500.5, rest.path("amountToInvest").asDouble());
            assertEquals(rest, app.tool("folio_get_rebalancing", args + "-1500.5}"));
            JsonNode held = app.get(path + "0&includeNotHeld=false");
            assertEquals(held, app.tool("folio_get_rebalancing", args + "0,\"includeNotHeld\":false}"));
            assertEquals(app.get(path + "0"), app.get(path + "0&includeNotHeld=true"), "the default is PP's");
        }
    }

    @Test
    void mcpPagingArgumentsFollowTheRestRules() throws Exception {
        try (TestApp app = TestApp.start(tempDir)) {
            String uuid = app.get("/api/v1/files/sample/accounts").get("accounts").get(0).get("uuid").asText();
            for (String limit : new String[] { "0", "-5", "1001", "\"abc\"", "2.5", "true", "[5]" }) {
                assertTrue(app.toolError("folio_list_transactions", "{\"fileId\":\"sample\",\"limit\":" + limit + "}")
                    .contains("'limit'"), limit);
                assertTrue(app.toolError("folio_get_ledger",
                    "{\"fileId\":\"sample\",\"uuid\":\"" + uuid + "\",\"limit\":" + limit + "}").contains("'limit'"), limit);
            }
            assertTrue(app.toolError("folio_list_transactions", "{\"fileId\":\"sample\",\"offset\":-1}")
                .contains("'offset' must be between 0"));
            assertTrue(app.toolError("folio_get_audit_log", "{\"fileId\":\"sample\",\"limit\":501}")
                .contains("between 1 and 500"));
            assertBadRequest(app, "/api/v1/files/sample/transactions?limit=0", "'limit' must be between 1 and 1000");

            assertEquals(5, app.tool("folio_list_transactions", "{\"fileId\":\"sample\",\"limit\":\"5\"}")
                .get("limit").asInt(), "numeric strings work as in a query string");

            JsonNode buys = app.tool("folio_list_transactions", "{\"fileId\":\"sample\",\"type\":\"BUY,SELL\",\"limit\":1000}");
            JsonNode buysArray = app.tool("folio_list_transactions",
                "{\"fileId\":\"sample\",\"type\":[\"BUY\",\"SELL\"],\"limit\":1000}");
            JsonNode all = app.tool("folio_list_transactions", "{\"fileId\":\"sample\",\"limit\":1000}");
            assertEquals(buys.get("totalCount").asInt(), buysArray.get("totalCount").asInt());
            assertTrue(buys.get("totalCount").asInt() < all.get("totalCount").asInt());

            JsonNode trades = app.tool("folio_list_trades",
                "{\"fileId\":\"sample\",\"sortBy\":\"Shares\",\"sortDir\":\"ASC\",\"status\":\"CLOSED\"}");
            JsonNode restTrades = app.get("/api/v1/files/sample/trades?sortBy=Shares&sortDir=ASC&status=CLOSED");
            assertEquals(restTrades.get("trades"), trades.get("trades"));

            assertEquals(app.get("/api/v1/files/sample/trades?result=PROFIT&lots=separate&search=e&groupBy=security"),
                app.tool("folio_list_trades",
                    "{\"fileId\":\"sample\",\"result\":\"PROFIT\",\"lots\":\"separate\",\"search\":\"e\",\"groupBy\":\"security\"}"));
            app.json("GET", "/api/v1/files/sample/trades?result=even", null, 400);
            app.json("GET", "/api/v1/files/sample/trades?groupBy=gone", null, 404);
        }
    }

    @Test
    void mcpToolSchemasListTheArgumentsTheToolsRead() throws Exception {
        try (TestApp app = TestApp.start(tempDir)) {
            JsonNode tools = app.mcp("tools/list", "{}").path("result").path("tools");
            assertProps(tools, "folio_list_transactions", "fileId", "filter", "from", "to", "currency", "type",
                "securityUuid", "plan", "search", "sortBy", "sortDir", "limit", "offset");
            assertProps(tools, "folio_list_trades", "fileId", "filter", "currency", "status", "result", "search", "security", "lots",
                "groupBy", "sortBy", "sortDir", "prices");
            assertProps(tools, "folio_list_holdings", "fileId", "filter", "asOf", "currency", "includeClosed", "groupBy", "prices");
            assertProps(tools, "folio_get_ledger", "fileId", "uuid", "asOf", "currency", "limit", "offset");
            assertProps(tools, "folio_list_security_performance", "fileId", "filter", "from", "to", "currency", "prices", "costMethod");
        }
    }

    private static void assertProps(JsonNode tools, String name, String... expected) {
        for (JsonNode tool : tools) {
            if (name.equals(tool.path("name").asText())) {
                Set<String> props = new HashSet<>();
                tool.path("inputSchema").path("properties").fieldNames().forEachRemaining(props::add);
                assertEquals(Set.of(expected), props, name);
                return;
            }
        }
        fail("no tool " + name);
    }

    @Test
    void mcpClientErrorsAreInvalidParams() throws Exception {
        try (TestApp app = TestApp.start(tempDir)) {
            JsonNode res = app.mcp("resources/read", "{\"uri\":\"folio://files/nope/accounting-rules\"}");
            assertEquals(-32602, res.path("error").path("code").asInt(), res.toString());
            res = app.mcp("prompts/get", "{\"name\":\"folio-broker-sync\",\"arguments\":{\"fileId\":\"nope\"}}");
            assertEquals(-32602, res.path("error").path("code").asInt(), res.toString());
            res = app.mcp("tools/call", "{\"arguments\":{}}");
            assertEquals(-32602, res.path("error").path("code").asInt(), res.toString());
            assertEquals("Missing tool name", res.path("error").path("message").asText());

            String big = "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"ping\",\"params\":{\"pad\":\"" + "x".repeat(1_100_000) + "\"}}";
            JsonNode tooLarge = app.json("POST", "/mcp", big, 200);
            assertEquals(-32600, tooLarge.path("error").path("code").asInt(), tooLarge.toString());
            assertTrue(tooLarge.path("error").path("message").asText().startsWith("Request too large"));
        }
    }

    @Test
    void securitySearchRejectsAQueryOfControlCharacters() throws Exception {
        try (TestApp app = TestApp.start(tempDir)) {
            JsonNode problem = app.json("GET", "/api/v1/search/securities?q=%00", null, 422);
            assertEquals("Query parameter 'q' must not be empty.", problem.path("detail").asText());
            assertTrue(app.toolError("folio_search_securities", "{\"query\":\"\\u0000\"}").contains("must not be empty"));
        }
    }

    @Test
    void dryRunResultsCarryNoMisleadingInnerDryRunFlag() throws Exception {
        try (TestApp app = TestApp.start(tempDir)) {
            String account = app.get("/api/v1/files/sample/accounts").get("accounts").get(0).get("uuid").asText();
            JsonNode res = app.changes("""
                {"dryRun":true,"changes":[{"op":"transactions.create","input":{"transactions":[
                  {"type":"DEPOSIT","date":"2026-03-08","amount":44.44,"accountUuid":"%s"}]}}]}""".formatted(account), 200);
            assertTrue(res.get("dryRun").asBoolean());
            JsonNode inner = res.get("results").get(0).get("result");
            assertEquals(1, inner.get("created").size());
            assertFalse(inner.has("dryRun"), inner.toString());
        }
    }
}
