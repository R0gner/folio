package dev.folio;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.net.URI;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/** Exporting and importing classifications in the JSON format of PP desktop, over HTTP and MCP. */
class TaxonomyExchangeTest {

    private static final ObjectMapper JSON = new ObjectMapper();
    private static final String FILE = "/api/v1/files/sample";

    @TempDir
    Path dir;
    private TestApp app;
    private JsonNode original;

    @BeforeEach
    void start() throws Exception {
        app = TestApp.start(dir);
        original = structure().get(0);
        assertTrue(original.path("categories").size() > 1, "fixture has a classification to exchange");
    }

    @AfterEach
    void stop() throws Exception {
        app.close();
    }

    @Test
    void anExportComesBackUnchangedAndMakesTheSameClassificationAnew() throws Exception {
        ObjectNode exported = export(original);
        assertEquals(original.path("name"), exported.path("name"));

        JsonNode again = preview(exported, original, true);
        assertFalse(again.path("changed").asBoolean(), again.toString());

        JsonNode created = apply(input(exported, null, false).put("name", "Twin"));
        assertTrue(created.path("result").path("created").asBoolean());
        assertEquals(List.of(), notes(created));
        JsonNode twin = structure().get(structure().size() - 1);
        assertEquals("Twin", twin.path("name").asText());
        assertEquals(outline(original), outline(twin));
        assertEquals(exported.path("categories"), export(twin).path("categories"));
    }

    @Test
    void thePreviewListsWhatTheImportThenDoes() throws Exception {
        ObjectNode file = export(original);
        ArrayNode categories = (ArrayNode) file.get("categories");
        String renamed = categories.get(0).path("name").asText();
        String removed = categories.get(1).path("name").asText();
        ((ObjectNode) categories.get(0)).put("color", "#123456");
        categories.remove(1);
        categories.addObject().put("name", "Brand new").put("key", "new");
        JsonNode vehicle = file.get("instruments").get(0);
        ((ObjectNode) vehicle).putArray("categories").addObject().put("key", "new").put("weight", 25.0);

        JsonNode merge = preview(file, original, false);
        assertFalse(changes(merge).contains("CATEGORY DELETE " + removed), "only deletes when asked to");

        JsonNode preview = preview(file, original, true);
        List<String> changes = changes(preview);
        assertTrue(changes.contains("CATEGORY UPDATE " + renamed), changes.toString());
        assertTrue(changes.contains("CATEGORY DELETE " + removed), changes.toString());
        assertTrue(changes.contains("CATEGORY CREATE Brand new"), changes.toString());
        assertTrue(changes.contains("ASSIGNMENT CREATE Brand new null->2500"), changes.toString());
        assertEquals(original, structure().get(0), "a preview writes nothing");

        JsonNode applied = apply(input(file, original, true));
        assertEquals(preview.path("result"), applied.path("result"));
        assertEquals(original.path("name"), structure().get(0).path("name"));
        assertFalse(preview(file, original, true).path("changed").asBoolean(), "a second import finds nothing to do");
    }

    @Test
    void whatPpLeavesOutIsNamedWithACode() throws Exception {
        ObjectNode file = JSON.createObjectNode().put("name", "Notes");
        file.putArray("categories").addObject().put("name", "A").put("key", "a");
        ArrayNode instruments = file.putArray("instruments");
        String known = export(original).path("instruments").get(0).path("identifiers").path("name").asText();
        assign(instruments, "Nobody's fund", "a", 100);
        assign(instruments, known, "a", 80);
        ArrayNode more = (ArrayNode) instruments.get(1).get("categories");
        more.addObject().put("key", "missing").put("weight", 10.0);
        more.addObject().put("key", "a").put("weight", 0.0);
        more.addObject().put("key", "a").put("weight", 30.0);
        assign(instruments, known, "a", 5);

        JsonNode result = apply(input(file, null, false));
        assertEquals(List.of("security-not-found", "category-not-found", "zero-share", "over-100", "listed-twice"), notes(result));
        JsonNode note = result.path("result").path("notes").get(0);
        assertEquals("Nobody's fund", note.path("params").path("name").asText());
    }

    @Test
    void otherFilesAreRefused() throws Exception {
        for (String json : new String[] {"[]", "{}", "no json", "{\"categories\":5}", "{\"categories\":[{\"name\":5}]}",
                "{\"categories\":[5]}", "null"}) {
            JsonNode error = change(body(true, JSON.createObjectNode().put("json", json).put("name", "X")), 422);
            assertEquals("taxonomy-file-invalid", error.path("code").asText(), json + " -> " + error);
        }
        change(body(true, input(export(original), null, false)), 409);
    }

    @Test
    void downloadsOneOrAllAndMcpAnswersTheSame() throws Exception {
        HttpResponse<String> one = get("?taxonomyId=" + original.path("id").asText());
        assertEquals(200, one.statusCode());
        assertTrue(one.headers().firstValue("Content-Disposition").orElse("").contains(".json"));
        assertEquals("no-store", one.headers().firstValue("Cache-Control").orElse(""));
        JsonNode all = JSON.readTree(get("").body());
        assertEquals(structure().size(), all.size());
        assertEquals(JSON.readTree(one.body()), all.get(0));
        assertEquals(all, app.tool("folio_export_taxonomies", "{\"fileId\":\"sample\"}"));
        assertEquals(404, get("?taxonomyId=nope").statusCode());
    }

    @Test
    void theFileFollowsTheOrderShown() throws Exception {
        change("""
            {"changes":[{"op":"category.sort","input":{"taxonomyId":"%s","by":"NAME"}}]}""".formatted(original.path("id").asText()), 200);
        List<String> shown = names(structure().get(0).path("categories"));
        assertEquals(shown, names(export(original).path("categories")));
    }

    // ---- helpers -----------------------------------------------------------------------------------

    private JsonNode structure() throws Exception {
        return app.get(FILE + "/taxonomy-structure").path("taxonomies");
    }

    private ObjectNode export(JsonNode taxonomy) throws Exception {
        return (ObjectNode) JSON.readTree(get("?taxonomyId=" + taxonomy.path("id").asText()).body());
    }

    private HttpResponse<String> get(String query) throws Exception {
        return app.http.send(HttpRequest.newBuilder(URI.create(app.base + FILE + "/export/taxonomies" + query)).GET().build(),
            HttpResponse.BodyHandlers.ofString());
    }

    private static ObjectNode input(JsonNode file, JsonNode target, boolean deleteMissing) {
        ObjectNode input = JSON.createObjectNode().put("json", file.toString()).put("deleteMissing", deleteMissing);
        return target == null ? input : input.put("taxonomyId", target.path("id").asText());
    }

    private static String body(boolean dryRun, ObjectNode input) {
        ObjectNode body = JSON.createObjectNode().put("dryRun", dryRun);
        body.putArray("changes").addObject().put("op", "taxonomy.import").set("input", input);
        return body.toString();
    }

    private JsonNode change(String body, int status) throws Exception {
        HttpResponse<String> response = app.http.send(HttpRequest.newBuilder(URI.create(app.base + FILE + "/changes"))
            .header("Content-Type", "application/json").POST(HttpRequest.BodyPublishers.ofString(body)).build(),
            HttpResponse.BodyHandlers.ofString());
        assertEquals(status, response.statusCode(), response.body());
        return JSON.readTree(response.body());
    }

    private JsonNode preview(ObjectNode file, JsonNode target, boolean deleteMissing) throws Exception {
        return change(body(true, input(file, target, deleteMissing)), 200).path("results").get(0);
    }

    private JsonNode apply(ObjectNode input) throws Exception {
        return change(body(false, input), 200).path("results").get(0);
    }

    private static void assign(ArrayNode instruments, String name, String key, double weight) {
        ObjectNode instrument = instruments.addObject();
        instrument.putObject("identifiers").put("name", name);
        instrument.putArray("categories").addObject().put("key", key).put("weight", weight);
    }

    private static List<String> notes(JsonNode result) {
        List<String> codes = new ArrayList<>();
        result.path("result").path("notes").forEach(n -> codes.add(n.path("code").asText()));
        return codes;
    }

    private static List<String> changes(JsonNode result) {
        List<String> out = new ArrayList<>();
        result.path("result").path("changes").forEach(c -> out.add(c.path("kind").asText() + " " + c.path("action").asText() + " "
            + c.path("path").asText() + (c.path("kind").asText().equals("ASSIGNMENT")
                ? " " + c.path("weightBefore").asText("null") + "->" + c.path("weight").asText("null") : "")));
        return out;
    }

    private static List<String> names(JsonNode categories) {
        List<String> out = new ArrayList<>();
        categories.forEach(c -> out.add(c.path("name").asText()));
        return out;
    }

    /** Names, colours, notes and assignments of the tree; target weights are not part of the format. */
    private static List<String> outline(JsonNode node) {
        List<String> out = new ArrayList<>();
        for (JsonNode c : node.path("categories").isMissingNode() ? node.path("children") : node.path("categories")) {
            List<String> assigned = new ArrayList<>();
            c.path("assignments").forEach(a -> assigned.add(a.path("uuid").asText() + "=" + a.path("weight").asInt()));
            assigned.sort(null);
            out.add(c.path("name").asText() + c.path("color") + c.path("note") + assigned + outline(c));
        }
        return out;
    }
}
