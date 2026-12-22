package dev.folio;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalDate;
import java.util.function.Consumer;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/** The user's dashboards over REST (ADR 0007): stored beside the portfolio file, whole document at a time. */
class DashboardApiTest {

    private static final String PATH = "/api/v1/files/sample/dashboards";

    @TempDir
    Path dataDir;

    private Path stored() {
        return dataDir.resolve("dashboards").resolve("sample.json");
    }

    @Test
    void savesAndReturnsTheWholeListWithoutTouchingThePortfolio() throws Exception {
        try (TestApp app = TestApp.start(dataDir)) {
            JsonNode empty = app.get(PATH);
            assertEquals("0", empty.get("version").asText());
            assertEquals(0, empty.get("dashboards").size());
            assertFalse(Files.exists(stored()), "reading stores nothing");

            byte[] portfolio = Files.readAllBytes(dataDir.resolve("sample.xml"));
            long revision = app.registry.require("sample").revision();

            ObjectNode request = request("0", dashboard("  Second  "), dashboard("First"));
            JsonNode saved = app.json("PUT", PATH, request.toString(), 200);
            assertNotEquals("0", saved.get("version").asText());
            JsonNode first = saved.get("dashboards").get(0);
            assertEquals("Second", first.get("name").asText());
            assertTrue(first.get("id").asText().length() > 10, "the server assigns the id");
            assertNotEquals(first.get("id"), saved.get("dashboards").get(1).get("id"));
            assertEquals(saved, app.get(PATH));

            // an id once assigned stays, and so does a widget type this version does not know
            ObjectNode again = TestApp.JSON.createObjectNode();
            again.set("expectedVersion", saved.get("version"));
            ArrayNode list = again.putArray("dashboards");
            list.add(saved.get("dashboards").get(1));
            list.add(saved.get("dashboards").get(0));
            JsonNode reordered = app.json("PUT", PATH, again.toString(), 200);
            assertEquals(first, reordered.get("dashboards").get(1));
            assertEquals("fromTheFuture", first.get("widgets").get(1).get("type").asText());

            assertEquals(revision, app.registry.require("sample").revision());
            assertEquals(java.util.Arrays.hashCode(portfolio),
                java.util.Arrays.hashCode(Files.readAllBytes(dataDir.resolve("sample.xml"))));
            assertEquals(0, app.backupCount());
        }
        try (TestApp restarted = TestApp.start(dataDir)) {
            assertEquals(2, restarted.get(PATH).get("dashboards").size());
        }
    }

    @Test
    void resolvesPpPeriodCodesButNotTheWebPresets() throws Exception {
        try (TestApp app = TestApp.start(dataDir)) {
            ObjectNode d = dashboard("Periods");
            d.put("period", "Y2024");
            widget(d, 0).put("period", "MAX"); // as a PP code this would be the current month
            widget(d, 1).put("period", "S2018-12-31");
            JsonNode saved = app.json("PUT", PATH, request(null, d).toString(), 200);
            JsonNode periods = saved.get("periods");
            assertEquals(2, periods.size());
            assertEquals("Y2024", periods.get(0).get("code").asText());
            assertEquals("2023-12-31", periods.get(0).get("from").asText());
            assertEquals("2024-12-31", periods.get(0).get("to").asText());
            assertEquals("2018-12-31", periods.get(1).get("from").asText());
            assertEquals(LocalDate.now().toString(), periods.get(1).get("to").asText());

            for (String bad : new String[] {"nonsense", "L0Y0", "G", "H"}) {
                ObjectNode invalid = dashboard("Bad");
                invalid.put("period", bad);
                assertEquals("period-invalid",
                    app.json("PUT", PATH, request(null, invalid).toString(), 422).get("code").asText(), bad);
            }
        }
    }

    @Test
    void aStaleVersionSavesNothing() throws Exception {
        try (TestApp app = TestApp.start(dataDir)) {
            String v1 = app.json("PUT", PATH, request("0", dashboard("Phone")).toString(), 200).get("version").asText();
            JsonNode conflict = app.json("PUT", PATH, request("0", dashboard("Desktop")).toString(), 409);
            assertEquals("dashboards-changed", conflict.get("code").asText());
            assertEquals(v1, conflict.get("params").get("version").asText());
            assertEquals("Phone", app.get(PATH).get("dashboards").get(0).get("name").asText());

            app.json("PUT", PATH, request(null, dashboard("Script")).toString(), 200);
            assertEquals("Script", app.get(PATH).get("dashboards").get(0).get("name").asText());
        }
    }

    @Test
    void refusesWhatItCannotStore() throws Exception {
        try (TestApp app = TestApp.start(dataDir)) {
            app.json("PUT", PATH, request(null, dashboard("Kept")).toString(), 200);
            refused(app, "dashboard-name-invalid", d -> d.put("name", "   "));
            refused(app, "dashboard-name-invalid", d -> d.put("name", "x".repeat(61)));
            refused(app, "dashboard-name-invalid", d -> d.remove("name"));
            refused(app, null, d -> widget(d, 0).put("width", 5));
            refused(app, null, d -> widget(d, 1).put("id", "a"));
            refused(app, null, d -> widget(d, 0).put("type", ""));
            refused(app, null, d -> widget(d, 0).put("title", "x".repeat(61)));
            refused(app, null, d -> widget(d, 0).putObject("options").put("text", "x".repeat(2001)));
            refused(app, null, d -> widget(d, 0).putObject("options").putNull("metric"));
            refused(app, null, d -> ((ArrayNode) d.get("widgets")).addNull());
            refused(app, "dashboard-widgets-limit", d -> {
                ArrayNode widgets = d.putArray("widgets");
                for (int i = 0; i < 61; i++) widgets.addObject().put("id", "w" + i).put("type", "kpi").put("width", 3);
            });
            ObjectNode[] many = new ObjectNode[31];
            java.util.Arrays.setAll(many, i -> dashboard("D" + i));
            assertEquals("dashboards-limit",
                app.json("PUT", PATH, request(null, many).toString(), 422).get("code").asText());
            app.json("PUT", PATH, "{}", 422);
            assertEquals("Kept", app.get(PATH).get("dashboards").get(0).get("name").asText());
            assertEquals(404, app.send("GET", "/api/v1/files/missing/dashboards", null).statusCode());
        }
    }

    @Test
    void anUnreadableDocumentIsNeverReplaced() throws Exception {
        try (TestApp app = TestApp.start(dataDir)) {
            for (String broken : new String[] {"{ not json", "{\"schema\":2,\"dashboards\":[]}"}) {
                Files.createDirectories(stored().getParent());
                Files.writeString(stored(), broken);
                assertEquals("dashboards-unreadable", app.json("GET", PATH, null, 503).get("code").asText());
                app.json("PUT", PATH, request(null, dashboard("New")).toString(), 503);
                assertEquals(broken, Files.readString(stored()));
            }
        }
    }

    @Test
    void readOnlyShowsButNeverSaves() throws Exception {
        try (TestApp app = TestApp.start(dataDir, true)) {
            assertEquals(0, app.get(PATH).get("dashboards").size());
            assertEquals("read-only",
                app.json("PUT", PATH, request("0", dashboard("No")).toString(), 403).get("code").asText());
            assertFalse(Files.exists(stored()));
        }
    }

    private static void refused(TestApp app, String code, Consumer<ObjectNode> change) throws Exception {
        ObjectNode d = dashboard("Changed");
        change.accept(d);
        JsonNode problem = app.json("PUT", PATH, request(null, d).toString(), 422);
        if (code != null) assertEquals(code, problem.get("code").asText());
    }

    private static ObjectNode request(String expectedVersion, ObjectNode... dashboards) {
        ObjectNode request = TestApp.JSON.createObjectNode();
        if (expectedVersion != null) request.put("expectedVersion", expectedVersion);
        ArrayNode list = request.putArray("dashboards");
        for (ObjectNode d : dashboards) list.add(d);
        return request;
    }

    private static ObjectNode dashboard(String name) {
        ObjectNode d = TestApp.JSON.createObjectNode().put("name", name);
        ArrayNode widgets = d.putArray("widgets");
        widgets.addObject().put("id", "a").put("type", "kpi").put("width", 3).putObject("options").put("metric", "ttwror");
        widgets.addObject().put("id", "b").put("type", "fromTheFuture").put("width", 12).put("filter", "all")
            .putObject("options").put("speed", "9").put("colour", "red");
        return d;
    }

    private static ObjectNode widget(ObjectNode dashboard, int index) {
        return (ObjectNode) dashboard.get("widgets").get(index);
    }
}
