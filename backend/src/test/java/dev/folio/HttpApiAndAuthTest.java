package dev.folio;

import static org.junit.jupiter.api.Assertions.*;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import dev.folio.api.FolioServer;
import dev.folio.core.PortfolioClientAdapter;
import dev.folio.service.CalculationService;
import dev.folio.service.FolioConfig;
import dev.folio.service.PersistenceService;
import dev.folio.service.PortfolioRegistry;
import dev.folio.service.QuoteUpdateService;
import java.net.CookieManager;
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

class HttpApiAndAuthTest {

    private static final ObjectMapper JSON = new ObjectMapper();

    @TempDir
    Path tempDir;

    private Path setupFixtureDir() throws Exception {
        Path source = Path.of(System.getProperty("folio.fixtures.dir", "../fixtures"), "sample.xml");
        Files.copy(source, tempDir.resolve("sample.xml"));
        return tempDir;
    }

    @Test
    void allReadEndpointsAndRfc9457ErrorsWorkInNoAuthMode() throws Exception {
        Path dataDir = setupFixtureDir();
        FolioConfig config = new FolioConfig(0, dataDir, null, "none", null, Set.of(), Map.of(), false, 7, false, 22);
        PortfolioClientAdapter adapter = new PortfolioClientAdapter();
        PersistenceService persistence = new PersistenceService(adapter, false, 7);

        try (PortfolioRegistry registry = new PortfolioRegistry(dataDir, adapter, Map.of());
             QuoteUpdateService quotes = new QuoteUpdateService(registry, adapter, persistence, false, 22)) {
            registry.start();
            CalculationService calc = new CalculationService(registry, adapter);

            try (FolioServer server = new FolioServer(config, registry, calc, quotes)) {
                int port = server.start(0);
                String base = "http://127.0.0.1:" + port;
                HttpClient http = HttpClient.newHttpClient();

                // Health
                JsonNode health = getJson(http, base + "/api/v1/health", 200);
                assertEquals("ok", health.get("status").asText());
                assertEquals(1, health.get("filesLoaded").asInt());

                // Files
                JsonNode files = getJson(http, base + "/api/v1/files", 200);
                assertEquals("sample", files.get("files").get(0).get("id").asText());

                // Accounts
                JsonNode accounts = getJson(http, base + "/api/v1/files/sample/accounts", 200);
                assertTrue(accounts.get("portfolios").size() > 0);
                assertTrue(accounts.get("accounts").size() > 0);

                // Overview
                JsonNode overview = getJson(http, base + "/api/v1/files/sample/overview", 200);
                assertTrue(overview.get("kpis").get("totalValue").asDouble() > 0);

                // Holdings
                JsonNode holdings = getJson(http, base + "/api/v1/files/sample/holdings", 200);
                assertTrue(holdings.get("holdings").size() > 0);
                String secUuid = holdings.get("holdings").get(0).get("securityUuid").asText();

                // Performance
                JsonNode perf = getJson(http, base + "/api/v1/files/sample/performance?from=2020-01-01&to=2020-12-31", 200);
                assertTrue(perf.get("series").size() > 0);

                // Instrument detail
                JsonNode inst = getJson(http, base + "/api/v1/files/sample/instruments/" + secUuid, 200);
                assertEquals(secUuid, inst.get("security").get("uuid").asText());
                // Trade markers sit at PP's gross price per share (fees/taxes excluded), in the quote currency.
                int checkedBuys = 0;
                for (JsonNode h : holdings.get("holdings")) {
                    JsonNode detail = getJson(
                        http, base + "/api/v1/files/sample/instruments/" + h.get("securityUuid").asText(), 200);
                    String secCurrency = detail.get("security").get("currency").asText();
                    for (JsonNode tx : detail.get("transactions")) {
                        if (!"BUY".equals(tx.get("type").asText()) || !secCurrency.equals(tx.get("currency").asText())) {
                            continue;
                        }
                        double gross = tx.get("amount").asDouble() - tx.get("fees").asDouble() - tx.get("taxes").asDouble();
                        assertEquals(gross / tx.get("shares").asDouble(), tx.get("grossPricePerShare").asDouble(), 0.01);
                        checkedBuys++;
                    }
                }
                assertTrue(checkedBuys > 0);
                // Indices carry no currency in PP; their detail page must still load.
                JsonNode dax = getJson(http, base + "/api/v1/files/sample/instruments/f52d3250-9a9f-4fd5-b4e4-5bcf705e0a15?from=2000-01-01", 200);
                assertTrue(dax.get("security").get("currency").isNull());
                assertTrue(dax.get("prices").size() > 0);

                // Dividends
                JsonNode divs = getJson(http, base + "/api/v1/files/sample/dividends", 200);
                assertTrue(divs.get("totalDividends").asDouble() > 0);

                // Taxonomies
                JsonNode tax = getJson(http, base + "/api/v1/files/sample/taxonomies", 200);
                assertTrue(tax.get("taxonomies").size() > 0);
                String taxId = tax.get("taxonomies").get(0).get("id").asText();

                // Taxonomy History
                JsonNode taxHist = getJson(
                    http, base + "/api/v1/files/sample/taxonomies/" + taxId + "/history?from=2019-01-01&to=2020-12-31", 200);
                assertEquals(taxId, taxHist.get("taxonomyId").asText());
                assertTrue(taxHist.get("dates").size() > 1);
                assertTrue(taxHist.get("categories").size() > 0);
                assertEquals(
                    taxHist.get("dates").size(),
                    taxHist.get("categories").get(0).get("values").size());

                // Unknown taxonomy history -> 404 RFC 9457
                HttpResponse<String> missingTax = http.send(
                    HttpRequest.newBuilder(URI.create(base + "/api/v1/files/sample/taxonomies/unknown-tax/history")).GET().build(),
                    HttpResponse.BodyHandlers.ofString());
                assertEquals(404, missingTax.statusCode());

                // Transactions
                JsonNode tx = getJson(http, base + "/api/v1/files/sample/transactions?limit=10&offset=0", 200);
                assertEquals(10, tx.get("transactions").size());

                // Transactions sorting (valid + invalid 400 RFC 9457)
                JsonNode txSorted = getJson(
                    http, base + "/api/v1/files/sample/transactions?sortBy=amount&sortDir=desc&limit=10&offset=0", 200);
                assertEquals(10, txSorted.get("transactions").size());
                assertTrue(
                    txSorted.get("transactions").get(0).get("amountInReportingCurrency").asDouble()
                        >= txSorted.get("transactions").get(9).get("amountInReportingCurrency").asDouble());

                HttpResponse<String> badSort = http.send(
                    HttpRequest.newBuilder(URI.create(base + "/api/v1/files/sample/transactions?sortBy=bogus")).GET().build(),
                    HttpResponse.BodyHandlers.ofString());
                assertEquals(400, badSort.statusCode());
                assertTrue(badSort.headers().firstValue("Content-Type").orElse("").contains("application/problem+json"));

                // Trades endpoint (valid + invalid 400 RFC 9457)
                JsonNode trades = getJson(
                    http, base + "/api/v1/files/sample/trades?status=all&sortBy=profitLoss&sortDir=desc", 200);
                assertTrue(trades.get("summary").get("totalTrades").asInt() > 0);
                assertEquals(trades.get("summary").get("totalTrades").asInt(), trades.get("trades").size());

                HttpResponse<String> badTradeStatus = http.send(
                    HttpRequest.newBuilder(URI.create(base + "/api/v1/files/sample/trades?status=bogus")).GET().build(),
                    HttpResponse.BodyHandlers.ofString());
                assertEquals(400, badTradeStatus.statusCode());
                assertTrue(badTradeStatus.headers().firstValue("Content-Type").orElse("").contains("application/problem+json"));

                // RFC 9457 404 Not Found
                HttpResponse<String> notFound = http.send(
                    HttpRequest.newBuilder(URI.create(base + "/api/v1/files/missing/overview")).GET().build(),
                    HttpResponse.BodyHandlers.ofString());
                assertEquals(404, notFound.statusCode());
                assertTrue(notFound.headers().firstValue("Content-Type").orElse("").contains("application/problem+json"));
                JsonNode problem = JSON.readTree(notFound.body());
                assertEquals(404, problem.get("status").asInt());

                // RFC 9457 400 Bad Request (invalid date)
                HttpResponse<String> badReq = http.send(
                    HttpRequest.newBuilder(URI.create(base + "/api/v1/files/sample/performance?from=not-a-date")).GET().build(),
                    HttpResponse.BodyHandlers.ofString());
                assertEquals(400, badReq.statusCode());
                assertTrue(badReq.headers().firstValue("Content-Type").orElse("").contains("application/problem+json"));
            }
        }
    }

    @Test
    void passwordAuthAndBearerTokensProtectApiEndpoints() throws Exception {
        Path dataDir = setupFixtureDir();
        FolioConfig config = new FolioConfig(
            0, dataDir, null, "password", "super-secret", Set.of("api-token-123"), Map.of(), false, 7, false, 22);
        PortfolioClientAdapter adapter = new PortfolioClientAdapter();
        PersistenceService persistence = new PersistenceService(adapter, false, 7);

        try (PortfolioRegistry registry = new PortfolioRegistry(dataDir, adapter, Map.of());
             QuoteUpdateService quotes = new QuoteUpdateService(registry, adapter, persistence, false, 22)) {
            registry.start();
            CalculationService calc = new CalculationService(registry, adapter);

            try (FolioServer server = new FolioServer(config, registry, calc, quotes)) {
                int port = server.start(0);
                String base = "http://127.0.0.1:" + port;
                HttpClient http = HttpClient.newBuilder()
                    .cookieHandler(new CookieManager())
                    .build();

                // Public health & auth status
                getJson(http, base + "/api/v1/health", 200);
                JsonNode statusBefore = getJson(http, base + "/api/v1/auth/status", 200);
                assertEquals("password", statusBefore.get("authMode").asText());
                assertFalse(statusBefore.get("authenticated").asBoolean());

                // Unauthenticated /files -> 401
                HttpResponse<String> unauth = http.send(
                    HttpRequest.newBuilder(URI.create(base + "/api/v1/files")).GET().build(),
                    HttpResponse.BodyHandlers.ofString());
                assertEquals(401, unauth.statusCode());

                // Valid Bearer token -> 200
                HttpResponse<String> withToken = http.send(
                    HttpRequest.newBuilder(URI.create(base + "/api/v1/files"))
                        .header("Authorization", "Bearer api-token-123")
                        .GET().build(),
                    HttpResponse.BodyHandlers.ofString());
                assertEquals(200, withToken.statusCode());
                for (String scheme : new String[] { "bearer", "BEARER" }) {
                    assertEquals(200, http.send(
                        HttpRequest.newBuilder(URI.create(base + "/api/v1/files"))
                            .header("Authorization", scheme + " api-token-123")
                            .GET().build(),
                        HttpResponse.BodyHandlers.ofString()).statusCode(), "auth scheme is case-insensitive: " + scheme);
                }

                // Wrong password -> 401
                HttpResponse<String> badLogin = http.send(
                    HttpRequest.newBuilder(URI.create(base + "/api/v1/auth/login"))
                        .header("Content-Type", "application/json")
                        .POST(HttpRequest.BodyPublishers.ofString("{\"password\":\"wrong\"}"))
                        .build(),
                    HttpResponse.BodyHandlers.ofString());
                assertEquals(401, badLogin.statusCode());

                // Correct password -> 200 + session cookie
                HttpResponse<String> goodLogin = http.send(
                    HttpRequest.newBuilder(URI.create(base + "/api/v1/auth/login"))
                        .header("Content-Type", "application/json")
                        .POST(HttpRequest.BodyPublishers.ofString("{\"password\":\"super-secret\"}"))
                        .build(),
                    HttpResponse.BodyHandlers.ofString());
                assertEquals(200, goodLogin.statusCode());

                // Cookie authenticates /files -> 200
                getJson(http, base + "/api/v1/files", 200);

                // Logout clears session -> /files returns 401 again
                HttpResponse<String> logout = http.send(
                    HttpRequest.newBuilder(URI.create(base + "/api/v1/auth/logout"))
                        .POST(HttpRequest.BodyPublishers.noBody())
                        .build(),
                    HttpResponse.BodyHandlers.ofString());
                assertEquals(200, logout.statusCode());

                HttpResponse<String> afterLogout = http.send(
                    HttpRequest.newBuilder(URI.create(base + "/api/v1/files")).GET().build(),
                    HttpResponse.BodyHandlers.ofString());
                assertEquals(401, afterLogout.statusCode());
            }
        }
    }

    @Test
    void tokensOnlyConfigReportsTokenModeAndRefusesBrowserLogin() throws Exception {
        Path dataDir = setupFixtureDir();
        FolioConfig config = new FolioConfig(0, dataDir, null, "none", null, Set.of("tok-only"), Map.of(), false, 7, false, 22);
        PortfolioClientAdapter adapter = new PortfolioClientAdapter();
        PersistenceService persistence = new PersistenceService(adapter, false, 7);
        try (PortfolioRegistry registry = new PortfolioRegistry(dataDir, adapter, Map.of());
             QuoteUpdateService quotes = new QuoteUpdateService(registry, adapter, persistence, false, 22)) {
            registry.start();
            try (FolioServer server = new FolioServer(config, registry, new CalculationService(registry, adapter), quotes)) {
                String base = "http://127.0.0.1:" + server.start(0);
                HttpClient http = HttpClient.newHttpClient();
                JsonNode status = getJson(http, base + "/api/v1/auth/status", 200);
                assertEquals("token", status.get("authMode").asText());
                assertFalse(status.get("authenticated").asBoolean());
                HttpResponse<String> login = http.send(HttpRequest.newBuilder(URI.create(base + "/api/v1/auth/login"))
                    .header("Content-Type", "application/json")
                    .POST(HttpRequest.BodyPublishers.ofString("{\"password\":\"x\"}")).build(),
                    HttpResponse.BodyHandlers.ofString());
                assertEquals(401, login.statusCode(), login.body());
                assertFalse(login.body().contains("\"authenticated\":true"));
                HttpResponse<String> withToken = http.send(HttpRequest.newBuilder(URI.create(base + "/api/v1/files"))
                    .header("Authorization", "Bearer tok-only").GET().build(), HttpResponse.BodyHandlers.ofString());
                assertEquals(200, withToken.statusCode());
            }
        }
    }

    @Test
    void corsAllowlistLeavesForeignOriginReadsAt200WithoutCorsHeaders() throws Exception {
        Path dataDir = setupFixtureDir();
        FolioConfig config = new FolioConfig(0, dataDir, null, "none", null, Set.of(), Map.of(), false, 7, false, 22,
            false, dev.folio.service.SnapshotRetention.defaults(), Set.of("http://allowed.example"));
        PortfolioClientAdapter adapter = new PortfolioClientAdapter();
        PersistenceService persistence = new PersistenceService(adapter, false, 7);
        try (PortfolioRegistry registry = new PortfolioRegistry(dataDir, adapter, Map.of());
             QuoteUpdateService quotes = new QuoteUpdateService(registry, adapter, persistence, false, 22)) {
            registry.start();
            try (FolioServer server = new FolioServer(config, registry, new CalculationService(registry, adapter), quotes)) {
                String base = "http://127.0.0.1:" + server.start(0);
                HttpClient http = HttpClient.newHttpClient();

                HttpResponse<String> foreign = http.send(HttpRequest.newBuilder(URI.create(base + "/api/v1/files"))
                    .header("Origin", "http://evil.example").GET().build(), HttpResponse.BodyHandlers.ofString());
                assertEquals(200, foreign.statusCode(), foreign.body());
                assertTrue(foreign.headers().firstValue("Access-Control-Allow-Origin").isEmpty());

                HttpResponse<String> allowed = http.send(HttpRequest.newBuilder(URI.create(base + "/api/v1/files"))
                    .header("Origin", "http://allowed.example").GET().build(), HttpResponse.BodyHandlers.ofString());
                assertEquals(200, allowed.statusCode());
                assertEquals("http://allowed.example", allowed.headers().firstValue("Access-Control-Allow-Origin").orElse(""));

                HttpResponse<String> foreignWrite = http.send(HttpRequest.newBuilder(URI.create(base + "/api/v1/files/sample/quotes/refresh"))
                    .header("Origin", "http://evil.example").POST(HttpRequest.BodyPublishers.noBody()).build(),
                    HttpResponse.BodyHandlers.ofString());
                assertEquals(403, foreignWrite.statusCode(), foreignWrite.body());
            }
        }
    }

    private static JsonNode getJson(HttpClient http, String url, int expectedStatus) throws Exception {
        HttpResponse<String> res = http.send(
            HttpRequest.newBuilder(URI.create(url)).GET().build(),
            HttpResponse.BodyHandlers.ofString());
        assertEquals(expectedStatus, res.statusCode(), "Unexpected status for " + url + ": " + res.body());
        return JSON.readTree(res.body());
    }
}
