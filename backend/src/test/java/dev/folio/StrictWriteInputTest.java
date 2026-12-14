package dev.folio;

import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import java.nio.file.Path;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/** Write inputs that used to be coerced or silently rounded are refused (swarm run 2: #501, #503, #505, #510, #513, #515, #530, #533, #534). */
class StrictWriteInputTest {

    @TempDir
    Path tempDir;

    private static String security(TestApp app) throws Exception {
        return app.get("/api/v1/files/sample/holdings").get("holdings").get(0).get("securityUuid").asText();
    }

    private static int status(TestApp app, String body) throws Exception {
        return app.send("POST", "/api/v1/files/sample/changes", body).statusCode();
    }

    @Test
    void refusesCoercedAndRoundedInputs() throws Exception {
        try (TestApp app = TestApp.start(tempDir)) {
            String sec = security(app);
            String account = app.get("/api/v1/files/sample/accounts").get("accounts").get(0).get("uuid").asText();
            String[] bad = {
                // numeric date read as epoch days
                "{\"op\":\"instrument.addEvent\",\"input\":{\"uuid\":\"%s\",\"date\":20000,\"type\":\"NOTE\",\"details\":\"x\"}}",
                // date-time in a date field
                "{\"op\":\"instrument.addEvent\",\"input\":{\"uuid\":\"%s\",\"date\":\"2026-01-01T10:00:00\",\"type\":\"NOTE\",\"details\":\"x\"}}",
                // number as string
                "{\"op\":\"instrument.split\",\"input\":{\"uuid\":\"%s\",\"date\":\"2026-01-01\",\"newShares\":\"2\",\"oldShares\":1}}",
                // price beyond what PP can store
                "{\"op\":\"instrument.setPrices\",\"input\":{\"uuid\":\"%s\",\"prices\":[{\"date\":\"2026-01-01\",\"close\":1e12}]}}",
                // 1:1 split event, empty note
                "{\"op\":\"instrument.addEvent\",\"input\":{\"uuid\":\"%s\",\"date\":\"2026-01-01\",\"type\":\"STOCK_SPLIT\",\"details\":\"1:1\"}}",
                "{\"op\":\"instrument.addEvent\",\"input\":{\"uuid\":\"%s\",\"date\":\"2026-01-01\",\"type\":\"NOTE\",\"details\":\"  \"}}",
                // reverse split that leaves a booking with 0 shares
                "{\"op\":\"instrument.split\",\"input\":{\"uuid\":\"%s\",\"date\":\"2099-01-01\",\"newShares\":1,\"oldShares\":1000000000000}}",
                // plan amount that rounds to 0.00
                "{\"op\":\"plan.create\",\"input\":{\"name\":\"tiny\",\"type\":\"DEPOSIT\",\"accountUuid\":\"ACCOUNT\",\"start\":\"2026-01-01\",\"amount\":0.004}}",
            };
            for (String change : bad) {
                int status = status(app, "{\"changes\":[" + change.formatted(sec).replace("ACCOUNT", account) + "]}");
                assertTrue(status == 400 || status == 422, change + " -> " + status);
            }
            // fractional category weight
            JsonNode t = app.changes("{\"changes\":[{\"op\":\"taxonomy.create\",\"input\":{\"name\":\"W\"}}]}", 200);
            String tid = t.get("results").get(0).get("uuid").asText();
            int status = status(app,
                "{\"changes\":[{\"op\":\"category.create\",\"input\":{\"taxonomyId\":\"" + tid + "\",\"name\":\"A\",\"weight\":12.5}}]}");
            assertTrue(status == 400 || status == 422, "fractional weight -> " + status);
            // nothing above changed the security's events
            JsonNode events = app.get("/api/v1/files/sample/instruments/" + sec).get("events");
            assertTrue(events.isEmpty(), "no event written: " + events);
        }
    }
}
