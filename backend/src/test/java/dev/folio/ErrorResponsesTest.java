package dev.folio;

import static org.junit.jupiter.api.Assertions.*;

import com.fasterxml.jackson.databind.JsonNode;
import java.net.Socket;
import java.net.URI;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/** Error responses: problem+json everywhere under /api, no Java/Jackson internals, coded not-found errors. */
class ErrorResponsesTest {

    @TempDir
    Path tempDir;

    private static void assertProblem(HttpResponse<String> res, int status) {
        assertEquals(status, res.statusCode(), res.body());
        assertTrue(res.headers().firstValue("Content-Type").orElse("").startsWith("application/problem+json"),
            "problem+json expected, got " + res.headers().firstValue("Content-Type") + ": " + res.body());
    }

    private static void assertNoInternals(String text) {
        for (String leak : new String[] { "dev.folio", "java.", "com.fasterxml", "Source:", "class " }) {
            assertFalse(text.contains(leak), "leaks '" + leak + "': " + text);
        }
    }

    /** Found by Schemathesis (api-fuzz.sh): both were 500s. */
    @Test
    void nullJsonBodiesAndBrokenMultipartAreClientErrors() throws Exception {
        try (TestApp app = TestApp.start(tempDir)) {
            String uuid = app.get("/api/v1/files/sample/instruments").path("instruments").get(0).path("uuid").asText();
            for (String[] route : new String[][] {
                    {"POST", "/api/v1/files"}, {"POST", "/api/v1/files/sample/changes"},
                    {"POST", "/api/v1/files/sample/instruments"}, {"PATCH", "/api/v1/files/sample/instruments/" + uuid},
                    {"PUT", "/api/v1/files/sample/accounting-rules"}}) {
                HttpResponse<String> res = app.send(route[0], route[1], "null");
                assertProblem(res, 400);
                assertNoInternals(res.body());
            }
            for (String path : new String[] { "/api/v1/files/import", "/api/v1/files/sample/import/csv" }) {
                HttpResponse<String> res = app.http.send(HttpRequest.newBuilder(URI.create(app.base + path))
                    .header("Content-Type", "multipart/form-data; boundary=xyz")
                    .POST(HttpRequest.BodyPublishers.ofString("--xyz\r\nContent-Disposition: form-data; name=\"\u001e\"\r\n\r\nx\r\n--xyz--\r\n"))
                    .build(), HttpResponse.BodyHandlers.ofString());
                assertProblem(res, 400);
                res = app.http.send(HttpRequest.newBuilder(URI.create(app.base + path))
                    .header("Content-Type", "multipart/form-data").POST(HttpRequest.BodyPublishers.noBody())
                    .build(), HttpResponse.BodyHandlers.ofString());
                assertProblem(res, 400);
            }
        }
    }

    @Test
    void spaFallbackServesOnlyClientRoutesAndManifestHasAType() throws Exception {
        Path web = tempDir.resolve("web");
        Files.createDirectories(web.resolve("assets"));
        Files.writeString(web.resolve("index.html"), "<!doctype html><html><body>Folio</body></html>");
        Files.writeString(web.resolve("manifest.webmanifest"), "{}");
        Path data = Files.createDirectories(tempDir.resolve("data"));
        try (TestApp app = TestApp.startWithStatic(data, web)) {
            HttpResponse<String> page = get(app, "/securities/abc", "*/*");
            assertEquals(200, page.statusCode());
            assertTrue(page.body().contains("Folio"));

            for (String path : new String[] { "/api/v1/nothing", "/api/v2/files", "/api/v1/files/sample/bogus" }) {
                assertProblem(get(app, path, "*/*"), 404);
                assertProblem(get(app, path, "text/html"), 404);
            }
            HttpResponse<String> asset = get(app, "/assets/missing.js", "*/*");
            assertEquals(404, asset.statusCode());
            assertFalse(asset.body().contains("<html"), "a missing chunk is not the app shell");
            assertFalse(asset.headers().firstValue("Cache-Control").orElse("").contains("immutable"));

            assertTrue(get(app, "/manifest.webmanifest", "*/*").headers().firstValue("Content-Type").orElse("")
                .startsWith("application/manifest+json"));
        }
    }

    @Test
    void malformedRequestTargetIsAProblem() throws Exception {
        try (TestApp app = TestApp.start(tempDir)) {
            int port = URI.create(app.base).getPort();
            try (Socket s = new Socket("127.0.0.1", port)) {
                OutputStream out = s.getOutputStream();
                out.write("GET /api/v1/%zz HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n"
                    .getBytes(StandardCharsets.US_ASCII));
                out.flush();
                InputStream in = s.getInputStream();
                String raw = new String(in.readAllBytes(), StandardCharsets.UTF_8);
                assertTrue(raw.startsWith("HTTP/1.1 400"), raw);
                assertTrue(raw.toLowerCase().contains("content-type: application/problem+json"), raw);
                assertTrue(raw.contains("\"status\":400"), raw);
            }
        }
    }

    @Test
    void jsonInputErrorsNameThePathNotJavaTypes() throws Exception {
        try (TestApp app = TestApp.start(tempDir)) {
            String cash = app.get("/api/v1/files/sample/accounts").get("portfolios").get(0)
                .get("referenceAccountUuid").asText();

            // Same impossible date: 422 on both write routes, with the item path.
            HttpResponse<String> tx = app.send("POST", "/api/v1/files/sample/transactions", """
                {"transactions":[{"type":"DEPOSIT","date":"2026-01-05","amount":1,"accountUuid":"%s"},
                                 {"type":"DEPOSIT","date":"2025-02-29","amount":1,"accountUuid":"%s"}]}
                """.formatted(cash, cash));
            assertProblem(tx, 422);
            String txDetail = TestApp.JSON.readTree(tx.body()).get("detail").asText();
            assertTrue(txDetail.contains("transactions[1].date") && txDetail.contains("2025-02-29"), txDetail);
            assertNoInternals(txDetail);

            String batch = app.changes("""
                {"changes":[{"op":"transactions.create","input":{"transactions":[
                  {"type":"DEPOSIT","date":"2026-02-01","amount":1,"accountUuid":"%s"},
                  {"type":"DEPOSIT","date":"2026-13-45","amount":2,"accountUuid":"%s"}]}}]}
                """.formatted(cash, cash), 422).get("detail").asText();
            assertTrue(batch.contains("transactions[1].date: invalid value '2026-13-45', expected a date (YYYY-MM-DD)"), batch);
            assertNoInternals(batch);

            String unknown = app.changes("{\"changes\":[{\"op\":\"account.create\",\"input\":{\"name\":\"X\",\"bogus\":1}}]}", 422)
                .get("detail").asText();
            assertTrue(unknown.contains("Unrecognized field \"bogus\""), unknown);
            assertNoInternals(unknown);

            HttpResponse<String> notJson = app.send("POST", "/api/v1/files/sample/changes", "not json");
            assertProblem(notJson, 400);
            assertNoInternals(notJson.body());
            HttpResponse<String> wrongShape = app.send("POST", "/api/v1/files/sample/changes",
                "{\"changes\":{\"op\":\"account.create\"}}");
            assertProblem(wrongShape, 422);
            assertTrue(wrongShape.body().contains("changes: expected an array"), wrongShape.body());

            // Quote-source endpoints: client errors, not 500.
            assertProblem(app.send("PUT", "/api/v1/quote-sources/EODHISTORICALDATA/keys", "not json"), 400);
            assertProblem(app.send("PUT", "/api/v1/quote-sources/EODHISTORICALDATA/keys", "[]"), 422);
            assertProblem(app.send("PUT", "/api/v1/quote-sources/EODHISTORICALDATA/keys", null), 400);
            assertProblem(app.send("PUT", "/api/v1/quote-sources/EODHISTORICALDATA/keys",
                "{\"keys\":{\"DIVVYDIARY_API_KEY\":{\"a\":1}}}"), 422);
            assertProblem(app.send("POST", "/api/v1/quote-sources/pp/login/complete", "{\"redirectUrl\":"), 400);

            // Over Javalin's body limit: a coded 413 problem.
            String big = "{\"content\":\"" + "x".repeat(1_100_000) + "\",\"scope\":\"file\"}";
            HttpResponse<String> tooLarge = app.send("PUT", "/api/v1/files/sample/accounting-rules", big);
            assertProblem(tooLarge, 413);
            assertEquals("request-too-large", TestApp.JSON.readTree(tooLarge.body()).get("code").asText());
            HttpResponse<String> prefs = app.http.send(HttpRequest.newBuilder(URI.create(app.base + "/api/v1/quote-sources/import-prefs"))
                .POST(HttpRequest.BodyPublishers.ofString("x".repeat(1_100_000))).build(), HttpResponse.BodyHandlers.ofString());
            assertProblem(prefs, 413);

            // Malformed multipart/form-data to import-prefs returns 400 (never 500 storage-failed).
            HttpResponse<String> badMultipart = app.http.send(HttpRequest.newBuilder(URI.create(app.base + "/api/v1/quote-sources/import-prefs"))
                .header("Content-Type", "multipart/form-data; boundary=---bogus")
                .POST(HttpRequest.BodyPublishers.ofString("not a valid multipart body")).build(), HttpResponse.BodyHandlers.ofString());
            assertProblem(badMultipart, 400);
            assertNoInternals(badMultipart.body());
        }
    }

    @Test
    void writeValidationErrorsCarryStableCodes() throws Exception {
        String cash = "e068fb14-2554-427e-b2d0-30dcc6e15717";
        try (TestApp app = TestApp.start(tempDir)) {
            app.changes("""
                {"changes":[{"op":"account.create","input":{"name":"Duplicate Target"}}]}""", 200);
            JsonNode duplicate = app.changes("""
                {"changes":[{"op":"account.create","input":{"name":"duplicate target"}}]}""", 409);
            assertEquals("account-exists", duplicate.get("code").asText(), duplicate.toString());
            assertEquals("duplicate target", duplicate.at("/params/name").asText());
            assertTrue(duplicate.get("detail").asText().contains("already exists"), duplicate.toString());

            JsonNode depotDup = app.json("POST", "/api/v1/files/sample/changes", """
                {"changes":[{"op":"depot.create","input":{"name":"Brokerage Account"}}]}""", 409);
            assertEquals("depot-exists", depotDup.get("code").asText(), depotDup.toString());

            JsonNode delete = app.changes("""
                {"changes":[{"op":"account.delete","input":{"uuid":"%s"}}]}""".formatted(cash), 422);
            assertEquals("account-has-transactions", delete.get("code").asText(), delete.toString());
            assertEquals("Deposit Account", delete.at("/params/name").asText());
            assertTrue(delete.get("detail").asText().contains("retire"), delete.toString());

            JsonNode currency = app.changes("""
                {"changes":[{"op":"account.update","input":{"uuid":"%s","currency":"USD"}}]}""".formatted(cash), 422);
            assertEquals("account-currency-locked", currency.get("code").asText(), currency.toString());
            assertEquals("Deposit Account", currency.at("/params/name").asText());

            String badBatch = """
                {"changes":[{"op":"transactions.create","input":{"transactions":[
                  {"type":"DEPOSIT","date":"2026-04-01","amount":10,"fees":1,"accountUuid":"%s"}]}}]}""".formatted(cash);
            JsonNode batch = app.changes(badBatch, 422);
            assertEquals("batch-validation-failed", batch.get("code").asText(), batch.toString());
            assertTrue(batch.get("detail").asText().contains("transactions[0]"), batch.toString());
            assertTrue(batch.get("detail").asText().contains("Batch validation failed (1 error(s))"), batch.toString());

            JsonNode batchRoute = app.json("POST", "/api/v1/files/sample/transactions", """
                {"transactions":[{"type":"DEPOSIT","date":"2026-04-01","amount":10,"fees":1,"accountUuid":"%s"}]}"""
                .formatted(cash), 422);
            assertEquals("batch-validation-failed", batchRoute.get("code").asText(), batchRoute.toString());

            JsonNode invalidInput = app.changes("""
                {"changes":[{"op":"transactions.create","input":{"transactions":[
                  {"type":"DEPOSIT","date":"2026-13-45","amount":10,"accountUuid":"%s"}]}}]}""".formatted(cash), 422);
            assertEquals("invalid-input", invalidInput.get("code").asText(), invalidInput.toString());

            // Duplicate taxonomy & sibling category carry stable ErrorCode + name param.
            JsonNode taxCreated = app.changes("""
                {"changes":[{"op":"taxonomy.create","input":{"name":"Custom Dup"}}]}""", 200);
            String taxId = taxCreated.at("/results/0/uuid").asText();
            JsonNode taxDup = app.changes("""
                {"changes":[{"op":"taxonomy.create","input":{"name":"custom dup"}}]}""", 409);
            assertEquals("taxonomy-exists", taxDup.get("code").asText(), taxDup.toString());
            assertEquals("Custom Dup", taxDup.at("/params/name").asText());

            app.changes("""
                {"changes":[{"op":"category.create","input":{"taxonomyId":"%s","name":"Tech"}}]}""".formatted(taxId), 200);
            JsonNode catDup = app.changes("""
                {"changes":[{"op":"category.create","input":{"taxonomyId":"%s","name":"tech"}}]}""".formatted(taxId), 409);
            assertEquals("category-exists", catDup.get("code").asText(), catDup.toString());
            assertEquals("Tech", catDup.at("/params/name").asText());
        }
    }

    @Test
    void notFoundErrorsCarryCodes() throws Exception {
        String zero = "00000000-0000-0000-0000-000000000000";
        try (TestApp app = TestApp.start(tempDir)) {
            JsonNode instrument = app.json("GET", "/api/v1/files/sample/instruments/" + zero, null, 404);
            assertEquals("instrument-not-found", instrument.get("code").asText());
            assertEquals(zero, instrument.at("/params/uuid").asText());
            assertEquals("taxonomy-not-found",
                app.json("GET", "/api/v1/files/sample/taxonomies/nope/history", null, 404).get("code").asText());
            assertEquals("transaction-not-found",
                app.json("DELETE", "/api/v1/files/sample/transactions/" + zero, null, 404).get("code").asText());
        }
    }

    @Test
    void writeMessagesSayWhatWentWrong() throws Exception {
        try (TestApp app = TestApp.start(tempDir)) {
            String early = app.changes("""
                {"changes":[{"op":"account.update","input":{"uuid":"$y","note":"x"}},
                            {"op":"account.create","ref":"$y","input":{"name":"Late","currency":"EUR"}}]}
                """, 422).get("detail").asText();
            assertTrue(early.contains("ref '$y' is used before the change that defines it"), early);

            assertTrue(app.toolError("folio_save_accounting_rules", "{\"fileId\":\"sample\",\"content\":\"\"}")
                .contains("must not be empty"));
        }
    }

    @Test
    void mcpAnswersNullIdsAndRejectsUnknownToolsAsProtocolErrors() throws Exception {
        try (TestApp app = TestApp.start(tempDir)) {
            JsonNode ping = app.json("POST", "/mcp", "{\"jsonrpc\":\"2.0\",\"id\":null,\"method\":\"ping\"}", 200);
            assertTrue(ping.has("result") && ping.get("id").isNull(), ping.toString());
            assertEquals(202, app.send("POST", "/mcp", "{\"jsonrpc\":\"2.0\",\"method\":\"ping\"}").statusCode());

            JsonNode unknown = app.mcp("tools/call", "{\"name\":\"no_such_tool\",\"arguments\":{}}");
            assertEquals(-32602, unknown.at("/error/code").asInt(), unknown.toString());
            assertEquals(-32602, app.mcp("tools/call", "{\"arguments\":{}}").at("/error/code").asInt());

            String bad = app.toolError("folio_create_transactions", """
                {"fileId":"sample","transactions":[{"type":"DEPOSIT","date":"2025-02-29","amount":1,"accountUuid":"x"}]}
                """);
            assertTrue(bad.contains("transactions[0].date"), bad);
            assertNoInternals(bad);
        }
    }

    private static HttpResponse<String> get(TestApp app, String path, String accept) throws Exception {
        return app.http.send(HttpRequest.newBuilder(URI.create(app.base + path)).header("Accept", accept).GET().build(),
            HttpResponse.BodyHandlers.ofString());
    }
}
