package dev.folio;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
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
 * Settings over REST and MCP (#317): reads carry a {@code version}, a write whose {@code expectedVersion} is no
 * longer current is refused (409 rules-changed / keys-changed) and changes nothing, writes without one keep
 * working (older clients, scripts, "save anyway").
 */
class SettingsRevisionApiTest {

    private static final String RULES = "/api/v1/files/sample/accounting-rules";
    private static final String EOD = "/api/v1/quote-sources/EODHISTORICALDATA/keys";

    @TempDir
    Path dataDir;

    @Test
    void aSecondTabCannotOverwriteNewerRules() throws Exception {
        try (TestApp app = TestApp.start(dataDir)) {
            String v0 = app.get(RULES).get("version").asText();
            // the starter template's version does not depend on its language
            assertEquals("default", v0);
            assertEquals(v0, app.get(RULES + "?lang=de").get("version").asText());

            JsonNode a = app.json("PUT", RULES, rules("# TAB-A X", v0), 200);
            String v1 = a.get("version").asText();
            assertNotEquals(v0, v1);
            assertEquals(v1, app.get(RULES).get("version").asText());

            JsonNode conflict = app.json("PUT", RULES, rules("# TAB-B Y", v0), 409);
            assertEquals("rules-changed", conflict.get("code").asText());
            assertEquals("https://folio.local/problems/conflict", conflict.get("type").asText());
            assertEquals(v1, conflict.get("params").get("version").asText());
            assertEquals("sample", conflict.get("params").get("file").asText());
            assertEquals("# TAB-A X", Files.readString(dataDir.resolve("sample.accounting.md")));

            // no expectedVersion ("Trotzdem speichern", scripts): last write wins, as before
            app.json("PUT", RULES, "{\"content\":\"# script\"}", 200);
            assertEquals("# script", Files.readString(dataDir.resolve("sample.accounting.md")));

            // MCP: same check, error names the conflict
            String current = app.tool("folio_get_accounting_rules", "{\"fileId\":\"sample\"}").get("version").asText();
            String error = app.toolError("folio_save_accounting_rules",
                "{\"fileId\":\"sample\",\"content\":\"# agent\",\"expectedVersion\":\"" + v1 + "\"}");
            assertTrue(error.contains("changed since version"), error);
            app.tool("folio_save_accounting_rules",
                "{\"fileId\":\"sample\",\"content\":\"# agent\",\"expectedVersion\":\"" + current + "\"}");
            assertEquals("# agent", Files.readString(dataDir.resolve("sample.accounting.md")));
        }
    }

    @Test
    void anEditOutsideFolioIsAConflictToo() throws Exception {
        try (TestApp app = TestApp.start(dataDir)) {
            String r1 = app.json("PUT", RULES, rules("# folio", null), 200).get("version").asText();
            Files.writeString(dataDir.resolve("sample.accounting.md"), "# edited in a text editor");
            assertEquals("rules-changed", app.json("PUT", RULES, rules("# folio again", r1), 409).get("code").asText());
            assertEquals("# edited in a text editor", Files.readString(dataDir.resolve("sample.accounting.md")));
        }
    }

    @Test
    void staleOrInvalidKeyChangesChangeNothing() throws Exception {
        try (TestApp app = TestApp.start(dataDir)) {
            String r0 = eod(app).get("version").asText();
            app.json("PUT", EOD, keys("first-1234", r0), 200);
            Path state = dataDir.resolve("quote-sources").resolve("state.json");
            byte[] saved = Files.readAllBytes(state);
            String r1 = eod(app).get("version").asText();
            assertNotEquals(r0, r1);

            JsonNode conflict = app.json("PUT", EOD, keys("second-9999", r0), 409);
            assertEquals("keys-changed", conflict.get("code").asText());
            assertEquals(r1, conflict.get("params").get("version").asText());
            assertEquals(409, app.send("DELETE", EOD + "?expectedVersion=" + r0, null).statusCode());
            assertEquals("••••1234", eod(app).get("keys").get(0).get("hint").asText());

            // one unknown entry: nothing applied, in memory or on disk
            app.json("PUT", EOD, "{\"keys\":{\"EOD_HISTORICAL_DATA_API_KEY\":\"third-5555\",\"BOGUS\":\"x\"},\"expectedVersion\":\""
                + r1 + "\"}", 422);
            assertEquals("••••1234", eod(app).get("keys").get(0).get("hint").asText());
            assertEquals(r1, eod(app).get("version").asText());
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
                            String rev = eod(app).get("version").asText();
                            String key = tab + "-key-" + i + "000";
                            if (app.send("PUT", EOD, keys(key, rev)).statusCode() == 200) acknowledged.add(key);
                        }
                        return acknowledged;
                    }));
                }
                List<String> acknowledged = new ArrayList<>();
                for (Future<List<String>> tab : tabs) acknowledged.addAll(tab.get());
                // every acknowledged save was based on the version it replaced: one per version step
                assertEquals(acknowledged.size(), Integer.parseInt(eod(app).get("version").asText()));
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

    private static String rules(String content, String version) {
        return "{\"content\":\"" + content + "\"" + (version == null ? "" : ",\"expectedVersion\":\"" + version + "\"") + "}";
    }

    private static String keys(String value, String version) {
        return "{\"keys\":{\"EOD_HISTORICAL_DATA_API_KEY\":\"" + value + "\"},\"expectedVersion\":\"" + version + "\"}";
    }
}
