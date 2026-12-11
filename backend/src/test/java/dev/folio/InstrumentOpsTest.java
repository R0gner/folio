package dev.folio;

import static org.junit.jupiter.api.Assertions.*;

import com.fasterxml.jackson.databind.JsonNode;
import java.nio.file.Path;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/** Package 3: securities complete (master data, prices, events, delete, feed test). */
class InstrumentOpsTest {

    @TempDir
    Path tempDir;

    @Test
    void masterDataPricesEventsAndDelete() throws Exception {
        try (TestApp app = TestApp.start(tempDir)) {
            JsonNode created = app.changes("""
                {"changes":[
                  {"op":"instrument.create","ref":"$s","input":{"name":"Probe AG","isin":"DE000PROBE01","wkn":"PROBE1",
                    "currency":"usd","targetCurrency":"EUR","calendar":"nyse","feed":"MANUAL","latestFeed":"MANUAL"}},
                  {"op":"instrument.setPrices","input":{"uuid":"$s","prices":[
                    {"date":"2026-01-02","close":10.5},{"date":"2026-01-05","close":11.25},{"date":"2026-01-06","close":12}]}},
                  {"op":"instrument.addEvent","input":{"uuid":"$s","date":"2026-01-05","type":"STOCK_SPLIT","details":"2:1"}},
                  {"op":"instrument.addEvent","input":{"uuid":"$s","date":"2026-01-06","type":"NOTE","details":"AGM"}}
                ]}""", 200);
            String uuid = created.get("results").get(0).get("uuid").asText();
            assertEquals(3, created.get("results").get(1).get("result").get("priceCount").asInt());

            JsonNode meta = findInstrument(app, uuid);
            assertEquals("USD", meta.get("currency").asText());
            assertEquals("EUR", meta.get("targetCurrency").asText());
            assertEquals("nyse", meta.get("calendar").asText());
            assertEquals(3, meta.get("priceCount").asInt());

            JsonNode detail = app.get("/api/v1/files/sample/instruments/" + uuid);
            assertEquals(2, detail.get("events").size());
            assertEquals("NOTE", detail.get("events").get(0).get("type").asText());
            assertEquals("2:1", detail.get("events").get(1).get("details").asText());

            // Overwrite one price, delete a range, delete an event, clear fields via empty strings
            app.changes("""
                {"changes":[
                  {"op":"instrument.setPrices","input":{"uuid":"%1$s","prices":[{"date":"2026-01-02","close":9}]}},
                  {"op":"instrument.deletePrices","input":{"uuid":"%1$s","from":"2026-01-05","to":"2026-01-05"}},
                  {"op":"instrument.deleteEvent","input":{"uuid":"%1$s","date":"2026-01-05","type":"STOCK_SPLIT"}},
                  {"op":"instrument.update","input":{"uuid":"%1$s","wkn":"","targetCurrency":"","retired":true}}
                ]}""".formatted(uuid), 200);
            meta = findInstrument(app, uuid);
            assertEquals(2, meta.get("priceCount").asInt());
            assertTrue(meta.get("wkn").isNull());
            assertTrue(meta.get("targetCurrency").isNull());
            assertTrue(meta.get("retired").asBoolean());
            assertEquals(1, app.get("/api/v1/files/sample/instruments/" + uuid).get("events").size());

            // Validation
            app.changes("""
                {"changes":[{"op":"instrument.update","input":{"uuid":"%s","feed":"NO_SUCH_FEED"}}]}""".formatted(uuid), 422);
            app.changes("""
                {"changes":[{"op":"instrument.addEvent","input":{"uuid":"%s","date":"2026-01-07","type":"DIVIDEND_PAYMENT"}}]}"""
                .formatted(uuid), 422);
            app.changes("""
                {"changes":[{"op":"instrument.refreshQuotes","input":{"uuid":"%s"}}]}""".formatted(uuid), 422);
            app.changes("""
                {"changes":[{"op":"instrument.deleteEvent","input":{"uuid":"%s","date":"2026-01-01","type":"NOTE"}}]}"""
                .formatted(uuid), 404);

            // A security with transactions cannot be deleted; an unused one can
            String held = app.get("/api/v1/files/sample/holdings").get("holdings").get(0).get("securityUuid").asText();
            assertTrue(app.changes("""
                {"changes":[{"op":"instrument.delete","input":{"uuid":"%s"}}]}""".formatted(held), 422)
                .get("detail").asText().contains("retire"));
            app.changes("""
                {"changes":[{"op":"instrument.delete","input":{"uuid":"%s"}}]}""".formatted(uuid), 200);
            assertNull(findInstrument(app, uuid));
        }
    }

    @Test
    void resourceRoutesAndMcpToolsAcceptTheFullInput() throws Exception {
        try (TestApp app = TestApp.start(tempDir)) {
            JsonNode created = app.json("POST", "/api/v1/files/sample/instruments",
                "{\"name\":\"Legacy\",\"calendar\":\"de\",\"source\":\"ui\"}", 201);
            String uuid = created.get("security").get("uuid").asText();
            assertEquals("de", findInstrument(app, uuid).get("calendar").asText());
            assertEquals("ui", app.get("/api/v1/files/sample/audit?limit=1").get("entries").get(0).get("source").asText());

            app.json("PATCH", "/api/v1/files/sample/instruments/" + uuid, "{\"latestFeedUrl\":\"https://example.org/q\"}", 200);
            app.tool("folio_update_instrument", """
                {"fileId":"sample","uuid":"%s","latestFeed":"MANUAL","wkn":"LEG001"}""".formatted(uuid));
            JsonNode meta = findInstrument(app, uuid);
            assertEquals("https://example.org/q", meta.get("latestFeedUrl").asText());
            assertEquals("LEG001", meta.get("wkn").asText());

            // Feed test never writes and rejects MANUAL
            int backups = app.backupCount();
            app.json("POST", "/api/v1/files/sample/instruments/test-feed", "{\"uuid\":\"" + uuid + "\"}", 422);
            assertTrue(app.toolError("folio_test_quote_feed", "{\"fileId\":\"sample\",\"feed\":\"MANUAL\"}").contains("MANUAL"));
            assertEquals(backups, app.backupCount());
        }
    }

    private static JsonNode findInstrument(TestApp app, String uuid) throws Exception {
        for (JsonNode i : app.get("/api/v1/files/sample/instruments").get("instruments")) {
            if (uuid.equals(i.get("uuid").asText())) return i;
        }
        return null;
    }
}
