package dev.folio;

import static org.junit.jupiter.api.Assertions.*;

import com.fasterxml.jackson.databind.JsonNode;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.file.Files;
import java.nio.file.Path;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.ClientFactory;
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
    void remainingReportsAreReachableOverMcp() throws Exception {
        try (TestApp app = TestApp.start(tempDir)) {
            String sec = app.get("/api/v1/files/sample/holdings").get("holdings").get(0).get("securityUuid").asText();
            String tax = app.get("/api/v1/files/sample/taxonomies").get("taxonomies").get(0).get("id").asText();
            assertTrue(app.tool("folio_get_performance", "{\"fileId\":\"sample\"}").has("kpis"));
            assertEquals(sec, app.tool("folio_get_instrument", "{\"fileId\":\"sample\",\"uuid\":\"" + sec + "\"}")
                .get("security").get("uuid").asText());
            assertTrue(app.tool("folio_list_dividends", "{\"fileId\":\"sample\"}").has("payments"));
            assertEquals(tax, app.tool("folio_get_taxonomy_history",
                "{\"fileId\":\"sample\",\"taxonomyId\":\"" + tax + "\"}").get("taxonomyId").asText());
            JsonNode file = app.tool("folio_create_file", "{\"name\":\"Agent\",\"format\":\"xml\"}");
            assertEquals("agent", file.get("id").asText());
            assertTrue(Files.exists(tempDir.resolve("Agent.xml")));
        }
    }
}
