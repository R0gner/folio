package dev.folio;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/**
 * Settings over REST and MCP (#317): reads carry a revision, a write based on an old one is refused with 409
 * revision-conflict and changes nothing, writes without one keep working (older clients, scripts).
 */
class SettingsRevisionApiTest {

    private static final String RULES = "/api/v1/files/sample/accounting-rules";
    private static final String EOD = "/api/v1/quote-sources/EODHISTORICALDATA/keys";

    @TempDir
    Path dataDir;

    @Test
    void aSecondTabCannotOverwriteNewerRules() throws Exception {
        try (TestApp app = TestApp.start(dataDir)) {
            HttpResponse<String> first = app.send("GET", RULES, null);
            JsonNode loaded = TestApp.JSON.readTree(first.body());
            String r0 = loaded.get("revision").asText();
            assertEquals("\"" + r0 + "\"", first.headers().firstValue("ETag").orElseThrow());
            // the starter template's revision does not depend on its language
            assertEquals(r0, app.get(RULES + "?lang=de").get("revision").asText());

            JsonNode a = app.json("PUT", RULES, rules("# TAB-A X", r0), 200);
            String r1 = a.get("revision").asText();
            assertNotEquals(r0, r1);
            assertEquals(r1, app.get(RULES).get("revision").asText());

            JsonNode conflict = app.json("PUT", RULES, rules("# TAB-B Y", r0), 409);
            assertEquals("revision-conflict", conflict.get("code").asText());
            assertEquals("https://folio.local/problems/conflict", conflict.get("type").asText());
            assertEquals(r1, conflict.get("params").get("revision").asText());
            assertEquals("# TAB-A X", Files.readString(dataDir.resolve("sample.accounting.md")));

            // If-Match works like the body field
            assertEquals(409, withIfMatch(app, "PUT", RULES, "{\"content\":\"# stale\"}", r0).statusCode());
            assertEquals(200, withIfMatch(app, "PUT", RULES, "{\"content\":\"# fresh\"}", r1).statusCode());
            // no revision: last write wins, as before
            app.json("PUT", RULES, "{\"content\":\"# script\"}", 200);
            assertEquals("# script", Files.readString(dataDir.resolve("sample.accounting.md")));

            // MCP: same check, error names the conflict
            String current = app.tool("folio_get_accounting_rules", "{\"fileId\":\"sample\"}").get("revision").asText();
            String error = app.toolError("folio_save_accounting_rules",
                "{\"fileId\":\"sample\",\"content\":\"# agent\",\"revision\":\"" + r1 + "\"}");
            assertTrue(error.contains("changed since revision"), error);
            app.tool("folio_save_accounting_rules",
                "{\"fileId\":\"sample\",\"content\":\"# agent\",\"revision\":\"" + current + "\"}");
            assertEquals("# agent", Files.readString(dataDir.resolve("sample.accounting.md")));
        }
    }

    @Test
    void anEditOutsideFolioIsAConflictToo() throws Exception {
        try (TestApp app = TestApp.start(dataDir)) {
            String r1 = app.json("PUT", RULES, rules("# folio", null), 200).get("revision").asText();
            Files.writeString(dataDir.resolve("sample.accounting.md"), "# edited in a text editor");
            app.json("PUT", RULES, rules("# folio again", r1), 409);
            assertEquals("# edited in a text editor", Files.readString(dataDir.resolve("sample.accounting.md")));
        }
    }

    @Test
    void staleOrInvalidKeyChangesChangeNothing() throws Exception {
        try (TestApp app = TestApp.start(dataDir)) {
            String r0 = eod(app).get("revision").asText();
            app.json("PUT", EOD, keys("first-1234", r0), 200);
            Path state = dataDir.resolve("quote-sources").resolve("state.json");
            byte[] saved = Files.readAllBytes(state);
            String r1 = eod(app).get("revision").asText();
            assertNotEquals(r0, r1);

            JsonNode conflict = app.json("PUT", EOD, keys("second-9999", r0), 409);
            assertEquals("revision-conflict", conflict.get("code").asText());
            assertEquals(409, withIfMatch(app, "DELETE", EOD, null, r0).statusCode());
            assertEquals("••••1234", eod(app).get("keys").get(0).get("hint").asText());

            // one unknown entry: nothing applied, in memory or on disk
            app.json("PUT", EOD, "{\"keys\":{\"EOD_HISTORICAL_DATA_API_KEY\":\"third-5555\",\"BOGUS\":\"x\"},\"revision\":\""
                + r1 + "\"}", 422);
            assertEquals("••••1234", eod(app).get("keys").get(0).get("hint").asText());
            assertEquals(r1, eod(app).get("revision").asText());
            assertArrayEquals(saved, Files.readAllBytes(state));
            assertTrue(Files.readString(state, StandardCharsets.UTF_8).contains("first-1234"));
        }
    }

    @Test
    void twoTabsSavingKeysAtOnceNeverLoseAnAcknowledgedSave() throws Exception {
        try (TestApp app = TestApp.start(dataDir)) {
            ExecutorService pool = Executors.newFixedThreadPool(2);
            try {
                List<Future<List<String>>> tabs = new ArrayList<>();
                for (String tab : List.of("a", "b")) {
                    tabs.add(pool.submit(() -> {
                        List<String> acknowledged = new ArrayList<>();
                        for (int i = 0; i < 6; i++) {
                            String rev = eod(app).get("revision").asText();
                            String key = tab + "-key-" + i + "000";
                            if (app.send("PUT", EOD, keys(key, rev)).statusCode() == 200) acknowledged.add(key);
                        }
                        return acknowledged;
                    }));
                }
                List<String> acknowledged = new ArrayList<>();
                for (Future<List<String>> tab : tabs) acknowledged.addAll(tab.get());
                // every acknowledged save was based on the revision it replaced: one per revision step
                assertEquals(acknowledged.size(), Integer.parseInt(eod(app).get("revision").asText()));
            } finally {
                pool.shutdownNow();
            }
        }
    }

    private static JsonNode eod(TestApp app) throws Exception {
        for (JsonNode s : app.get("/api/v1/quote-sources").get("sources")) {
            if (s.get("id").asText().equals("EODHISTORICALDATA")) return s;
        }
        throw new AssertionError("no EODHISTORICALDATA source");
    }

    private static String rules(String content, String revision) {
        return "{\"content\":\"" + content + "\"" + (revision == null ? "" : ",\"revision\":\"" + revision + "\"") + "}";
    }

    private static String keys(String value, String revision) {
        return "{\"keys\":{\"EOD_HISTORICAL_DATA_API_KEY\":\"" + value + "\"},\"revision\":\"" + revision + "\"}";
    }

    private static HttpResponse<String> withIfMatch(TestApp app, String method, String path, String body,
                                                    String revision) throws Exception {
        HttpRequest request = HttpRequest.newBuilder(URI.create(app.base + path))
            .header("Content-Type", "application/json").header("If-Match", "\"" + revision + "\"")
            .method(method, body == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofString(body))
            .build();
        return HttpClient.newHttpClient().send(request, HttpResponse.BodyHandlers.ofString());
    }
}
