package dev.folio;

import static org.junit.jupiter.api.Assertions.*;

import com.fasterxml.jackson.databind.JsonNode;
import dev.folio.core.PortfolioClientAdapter;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.file.Files;
import java.nio.file.Path;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.ClientFactory;
import name.abuchen.portfolio.model.ClientProperties;
import org.eclipse.core.runtime.NullProgressMonitor;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/** Package 7: new files, download, base currency and the remaining read reports over MCP. */
class FileOpsTest {

    @TempDir
    Path tempDir;

    @Test
    void createEmptyFileBuildItUpAndDownloadIt() throws Exception {
        try (TestApp app = TestApp.start(tempDir)) {
            JsonNode created = app.json("POST", "/api/v1/files", "{\"name\":\"Family Plan\",\"baseCurrency\":\"usd\"}", 201);
            String id = created.get("id").asText();
            assertEquals("family-plan", id);
            assertEquals("USD", created.get("baseCurrency").asText());
            assertTrue(Files.exists(tempDir.resolve("Family Plan.portfolio")));
            app.json("POST", "/api/v1/files", "{\"name\":\"family plan\"}", 409);
            app.json("POST", "/api/v1/files", "{\"name\":\"../escape\"}", 422);

            // Base currency may change while the file is empty, not afterwards
            app.json("POST", "/api/v1/files/" + id + "/changes",
                "{\"changes\":[{\"op\":\"file.update\",\"input\":{\"baseCurrency\":\"EUR\"}}]}", 200);
            app.json("POST", "/api/v1/files/" + id + "/changes", """
                {"changes":[{"op":"account.create","ref":"$c","input":{"name":"Cash"}},
                  {"op":"transactions.create","input":{"transactions":[
                    {"type":"DEPOSIT","date":"2026-01-02","amount":100,"accountUuid":"$c"}]}}]}""", 200);
            app.json("POST", "/api/v1/files/" + id + "/changes",
                "{\"changes\":[{\"op\":\"file.update\",\"input\":{\"baseCurrency\":\"CHF\"}}]}", 422);
            assertEquals("EUR", app.get("/api/v1/files/" + id + "/accounts").get("accounts").get(0).get("currency").asText());

            HttpResponse<byte[]> res = HttpClient.newHttpClient().send(HttpRequest.newBuilder(
                URI.create(app.base + "/api/v1/files/" + id + "/download")).GET().build(),
                HttpResponse.BodyHandlers.ofByteArray());
            assertEquals(200, res.statusCode());
            assertTrue(res.headers().firstValue("Content-Disposition").orElse("").contains("Family_Plan.portfolio"));
            Path copy = Files.createTempFile("folio-download", ".portfolio");
            Files.write(copy, res.body());
            Client loaded = ClientFactory.load(copy.toFile(), null, new NullProgressMonitor());
            assertEquals("EUR", loaded.getBaseCurrency());
            assertEquals(1, loaded.getAccounts().get(0).getTransactions().size());
            Files.delete(copy);
        }
    }

    @Test
    void theRiskFreeRateIsWhatPpReadsAndTheSharpeRatioFollows() throws Exception {
        try (TestApp app = TestApp.start(tempDir)) {
            String changes = "/api/v1/files/sample/changes";
            String risk = "/api/v1/files/sample/performance/risk?from=2019-03-12&to=2021-08-17";
            double before = app.get(risk).get("figures").get("sharpeRatio").asDouble();
            JsonNode done = app.json("POST", changes,
                "{\"changes\":[{\"op\":\"file.update\",\"input\":{\"riskFreeRate\":0.0235}}]}", 200);
            assertEquals(0.0235, done.get("results").get(0).get("result").get("riskFreeRate").asDouble());

            JsonNode figures = app.get(risk).get("figures");
            assertEquals(0.0235, figures.get("riskFreeRate").asDouble());
            assertTrue(figures.get("sharpeRatio").asDouble() < before);
            Client stored = ClientFactory.load(tempDir.resolve("sample.xml").toFile(), null, new NullProgressMonitor());
            assertEquals(0.0235, new ClientProperties(stored).getRiskFreeRateOfReturn());

            JsonNode logged = app.get("/api/v1/files/sample/audit?limit=1").get("entries").get(0).get("changes").get(0).get("values");
            assertEquals("[{\"field\":\"riskFreeRate\",\"from\":\"0 %\",\"to\":\"2.35 %\"}]", logged.toString());

            for (String invalid : new String[] {"-1", "2.35"}) {
                app.json("POST", changes,
                    "{\"changes\":[{\"op\":\"file.update\",\"input\":{\"riskFreeRate\":" + invalid + "}}]}", 422);
            }
        }
    }

    @Test
    void concurrentCreatesWithOneNameMakeExactlyOneFile() throws Exception {
        try (TestApp app = TestApp.startEmpty(tempDir)) {
            int n = 8;
            java.util.concurrent.CountDownLatch go = new java.util.concurrent.CountDownLatch(1);
            java.util.concurrent.ExecutorService pool = java.util.concurrent.Executors.newFixedThreadPool(n);
            java.util.List<java.util.concurrent.Future<Integer>> results = new java.util.ArrayList<>();
            for (int i = 0; i < n; i++) {
                // Differs only in case and format: still the same name.
                String body = i % 2 == 0 ? "{\"name\":\"Race\"}" : "{\"name\":\"race\",\"format\":\"xml\"}";
                results.add(pool.submit(() -> {
                    go.await();
                    return app.send("POST", "/api/v1/files", body).statusCode();
                }));
            }
            go.countDown();
            java.util.List<Integer> codes = new java.util.ArrayList<>();
            for (var r : results) codes.add(r.get());
            pool.shutdown();
            assertEquals(1, codes.stream().filter(c -> c == 201).count(), codes.toString());
            assertEquals(n - 1, codes.stream().filter(c -> c == 409).count(), codes.toString());
            try (var files = Files.list(tempDir)) {
                assertEquals(1, files.filter(p -> p.getFileName().toString().toLowerCase().startsWith("race.")).count());
            }
            assertEquals(1, app.get("/api/v1/files").get("files").size());
        }
    }

    @Test
    void firstStartWithoutAnyFileThenImportOne() throws Exception {
        try (TestApp app = TestApp.startEmpty(tempDir)) {
            assertEquals(0, app.get("/api/v1/files").get("files").size());
            assertEquals(200, app.send("GET", "/api/v1/health", null).statusCode());
            assertEquals(0, app.tool("folio_list_files", "{}").get("files").size());
            assertEquals(404, app.send("GET", "/api/v1/files/sample/overview", null).statusCode());

            byte[] sample = Files.readAllBytes(TestApp.sampleFixture());
            String url = app.base + "/api/v1/files/import";
            HttpResponse<String> res = TestApp.postMultipart(app.http, url, "file", "My Depot (2).xml", "application/xml", sample);
            assertEquals(201, res.statusCode(), res.body());
            JsonNode imported = TestApp.JSON.readTree(res.body());
            assertEquals("my-depot-2", imported.get("id").asText());
            assertTrue(imported.get("transactionsCount").asInt() > 0);
            assertTrue(Files.exists(tempDir.resolve("My Depot 2.xml")));
            assertTrue(app.get("/api/v1/files/my-depot-2/holdings").get("holdings").size() > 0);

            assertCode(TestApp.postMultipart(app.http, url, "file", "my depot 2.portfolio", "application/octet-stream", sample),
                409, "file-exists");
            assertCode(TestApp.postMultipart(app.http, url, "file", "notes.xml", "application/xml",
                "hello".getBytes()), 422, "file-invalid");
            assertCode(TestApp.postMultipart(app.http, url, "file", "export.csv", "text/csv", sample), 422, "file-invalid");
            HttpResponse<String> truncated = TestApp.postMultipart(app.http, url, "file", "truncated.xml", "application/xml",
                java.util.Arrays.copyOf(sample, 3000));
            assertCode(truncated, 422, "file-invalid");
            assertEquals("Not a readable Portfolio Performance file.",
                TestApp.JSON.readTree(truncated.body()).get("detail").asText(), "no PP parser dump in the detail");

            Path encrypted = Files.createTempFile("folio-encrypted", ".portfolio");
            Client client = ClientFactory.load(TestApp.sampleFixture().toFile(), null, new NullProgressMonitor());
            new PortfolioClientAdapter().save(client, encrypted, "secret".toCharArray());
            HttpResponse<String> locked = TestApp.postMultipart(app.http, url, "file", "Locked <copy>.portfolio",
                "application/octet-stream", Files.readAllBytes(encrypted));
            assertCode(locked, 422, "file-encrypted");
            assertEquals("Locked <copy>.portfolio", TestApp.JSON.readTree(locked.body()).at("/params/name").asText(),
                "the message names the file the user picked");
            Files.delete(encrypted);

            try (var left = Files.list(tempDir)) {
                assertTrue(left.noneMatch(p -> p.getFileName().toString().startsWith(".folio-")),
                    "no temporary upload may stay behind");
            }
            assertEquals(1, app.get("/api/v1/files").get("files").size());
        }
    }

    private static void assertCode(HttpResponse<String> res, int status, String code) throws Exception {
        assertEquals(status, res.statusCode(), res.body());
        assertEquals(code, TestApp.JSON.readTree(res.body()).path("code").asText(), res.body());
    }

    @Test
    void remainingReportsAreReachableOverMcp() throws Exception {
        try (TestApp app = TestApp.start(tempDir)) {
            String sec = app.get("/api/v1/files/sample/holdings").get("holdings").get(0).get("securityUuid").asText();
            String tax = app.get("/api/v1/files/sample/taxonomies").get("taxonomies").get(0).get("id").asText();
            assertTrue(app.tool("folio_get_performance", "{\"fileId\":\"sample\"}").has("kpis"));
            assertEquals(sec, app.tool("folio_get_instrument", "{\"fileId\":\"sample\",\"uuid\":\"" + sec + "\"}")
                .get("security").get("uuid").asText());
            assertTrue(app.tool("folio_list_dividends", "{\"fileId\":\"sample\"}").has("payments"));
            assertEquals(app.get("/api/v1/files/sample/taxonomies/" + tax + "/rebalancing"), app.tool("folio_get_rebalancing",
                "{\"fileId\":\"sample\",\"taxonomyId\":\"" + tax + "\"}"));
            assertEquals(tax, app.tool("folio_get_taxonomy_history",
                "{\"fileId\":\"sample\",\"taxonomyId\":\"" + tax + "\"}").get("taxonomyId").asText());
            JsonNode file = app.tool("folio_create_file", "{\"name\":\"Agent\",\"format\":\"xml\"}");
            assertEquals("agent", file.get("id").asText());
            assertTrue(Files.exists(tempDir.resolve("Agent.xml")));
        }
    }
}
