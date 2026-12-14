package dev.folio;

import static org.junit.jupiter.api.Assertions.assertEquals;

import com.fasterxml.jackson.databind.JsonNode;
import java.nio.file.Path;
import java.time.LocalDate;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/** instrument.split: PP's split wizard (shares and prices before the ex-date, plus the event). */
class StockSplitTest {

    @TempDir
    Path tempDir;

    @Test
    void splitDoublesSharesHalvesPricesAndKeepsTheValue() throws Exception {
        try (TestApp app = TestApp.start(tempDir)) {
            JsonNode before = app.get("/api/v1/files/sample/holdings").get("holdings").get(0);
            String sec = before.get("securityUuid").asText();
            String exDate = LocalDate.now().plusDays(1).toString();
            JsonNode res = app.changes("""
                {"changes":[{"op":"instrument.split","input":{"uuid":"%s","date":"%s","newShares":2,"oldShares":1}}]}"""
                .formatted(sec, exDate), 200);
            JsonNode result = res.get("results").get(0).get("result");
            assertEquals("2:1", result.get("ratio").asText());

            JsonNode after = null;
            for (JsonNode h : app.get("/api/v1/files/sample/holdings").get("holdings")) {
                if (h.get("securityUuid").asText().equals(sec)) after = h;
            }
            assertEquals(before.get("shares").asDouble() * 2, after.get("shares").asDouble(), 1e-6);
            assertEquals(before.get("currentPrice").asDouble() / 2, after.get("currentPrice").asDouble(), 1e-4);
            assertEquals(before.get("marketValue").asDouble(), after.get("marketValue").asDouble(), 0.02);

            JsonNode events = app.get("/api/v1/files/sample/instruments/" + sec).get("events");
            boolean recorded = false;
            for (JsonNode e : events) {
                recorded |= "STOCK_SPLIT".equals(e.get("type").asText()) && "2:1".equals(e.get("details").asText());
            }
            assertEquals(true, recorded);
        }
    }

    @Test
    void equalSidesAreRejected() throws Exception {
        try (TestApp app = TestApp.start(tempDir)) {
            String sec = app.get("/api/v1/files/sample/holdings").get("holdings").get(0).get("securityUuid").asText();
            app.changes("""
                {"changes":[{"op":"instrument.split","input":{"uuid":"%s","date":"2026-01-01","newShares":1,"oldShares":1}}]}"""
                .formatted(sec), 422);
        }
    }
}
