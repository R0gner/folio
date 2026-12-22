package dev.folio;

import static org.junit.jupiter.api.Assertions.*;

import com.fasterxml.jackson.databind.JsonNode;
import dev.folio.core.PortfolioClientAdapter;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import name.abuchen.portfolio.model.Classification;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.Taxonomy;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/** Package 5: taxonomies, category trees and assignments via the operation core. */
class TaxonomyOpsTest {

    @TempDir
    Path tempDir;

    @Test
    void buildTreeAssignSecurityAndAccountThenReshapeIt() throws Exception {
        try (TestApp app = TestApp.start(tempDir)) {
            String sec = app.get("/api/v1/files/sample/holdings").get("holdings").get(0).get("securityUuid").asText();
            String cash = app.get("/api/v1/files/sample/accounts").get("accounts").get(0).get("uuid").asText();

            JsonNode res = app.changes("""
                {"changes":[
                  {"op":"taxonomy.create","ref":"$tax","input":{"name":"Risk"}},
                  {"op":"category.create","ref":"$safe","input":{"taxonomyId":"$tax","name":"Safe","color":"#00AA00","weight":3000}},
                  {"op":"category.create","ref":"$risky","input":{"taxonomyId":"$tax","name":"Risky","weight":7000}},
                  {"op":"category.create","ref":"$em","input":{"taxonomyId":"$tax","parentId":"$risky","name":"Emerging"}},
                  {"op":"taxonomy.assign","input":{"taxonomyId":"$tax","assignments":[
                    {"uuid":"%s","categories":[{"categoryId":"$em","weight":6000},{"categoryId":"$safe","weight":4000}]},
                    {"uuid":"%s","categories":[{"categoryId":"$safe"}]}]}}
                ]}""".formatted(sec, cash), 200);
            String tax = res.get("results").get(0).get("uuid").asText();
            String safe = res.get("results").get(1).get("uuid").asText();
            String risky = res.get("results").get(2).get("uuid").asText();
            String em = res.get("results").get(3).get("uuid").asText();
            assertEquals("#00aa00", res.get("results").get(1).get("result").get("category").get("color").asText());
            assertEquals(risky, res.get("results").get(3).get("result").get("category").get("parentId").asText());
            assertEquals(3, res.get("results").get(4).get("result").get("assignments").asInt(), res.get("results").get(4).toString());

            JsonNode tree = taxonomy(app, tax);
            assertNotNull(tree, "new taxonomy is readable");
            assertEquals("Safe", tree.get("categories").get(0).get("name").asText());
            assertEquals(0.3, tree.get("categories").get(0).get("targetWeight").asDouble(), 1e-9);
            assertEquals("Emerging", tree.get("categories").get(1).get("children").get(0).get("name").asText());

            // Reorder, move to top level, rename; cycles and sibling duplicates are rejected
            app.changes("""
                {"changes":[{"op":"category.update","input":{"taxonomyId":"%s","id":"%s","position":0}}]}"""
                .formatted(tax, risky), 200);
            assertEquals("Risky", taxonomy(app, tax).get("categories").get(0).get("name").asText());
            app.changes("""
                {"changes":[{"op":"category.update","input":{"taxonomyId":"%s","id":"%s","parentId":"%s"}}]}"""
                .formatted(tax, risky, em), 422);
            app.changes("""
                {"changes":[{"op":"category.update","input":{"taxonomyId":"%s","id":"%s","name":"safe"}}]}"""
                .formatted(tax, risky), 409);
            app.changes("""
                {"changes":[{"op":"category.update","input":{"taxonomyId":"%s","id":"%s","parentId":"%s","name":"EM"}}]}"""
                .formatted(tax, em, tax), 200);
            tree = taxonomy(app, tax);
            assertEquals(4, tree.get("categories").size(), "3 categories + the report's unassigned bucket");
            assertEquals("EM", tree.get("categories").get(2).get("name").asText());
            assertEquals(0, tree.get("categories").get(0).get("children").size());

            // Weights over 100% per security are rejected; deleting a category drops its assignments
            app.changes("""
                {"changes":[{"op":"taxonomy.assign","input":{"taxonomyId":"%s","assignments":[
                  {"uuid":"%s","categories":[{"categoryId":"%s","weight":6000},{"categoryId":"%s","weight":6000}]}]}}]}"""
                .formatted(tax, sec, safe, em), 422);
            JsonNode del = app.changes("""
                {"changes":[{"op":"category.delete","input":{"taxonomyId":"%s","id":"%s"}}]}""".formatted(tax, safe), 200);
            assertEquals(2, del.get("results").get(0).get("result").get("assignmentsRemoved").asInt());

            // Rename and delete the taxonomy; names are unique
            app.changes("""
                {"changes":[{"op":"taxonomy.create","input":{"name":"risk"}}]}""", 409);
            app.changes("""
                {"changes":[{"op":"taxonomy.update","input":{"id":"%s","name":"Risk buckets"}}]}""".formatted(tax), 200);
            assertEquals("Risk buckets", taxonomy(app, tax).get("name").asText());
            app.changes("""
                {"changes":[{"op":"taxonomy.delete","input":{"id":"%s"}}]}""".formatted(tax), 200);
            assertNull(taxonomy(app, tax));
        }
    }

    @Test
    void createFromPortfolioPerformanceTemplate() throws Exception {
        try (TestApp app = TestApp.start(tempDir)) {
            JsonNode res = app.changes("""
                {"changes":[{"op":"taxonomy.create","input":{"template":"regions-msci","name":"MSCI regions"}}]}""", 200);
            JsonNode state = res.get("results").get(0).get("result");
            assertEquals("MSCI regions", state.get("name").asText());
            assertTrue(state.get("categories").size() > 50, "template categories are created");
            for (JsonNode c : state.get("categories")) {
                assertTrue(c.get("color").asText().matches("#[0-9a-fA-F]{6}"), c.toString());
            }
            assertNotNull(taxonomy(app, state.get("id").asText()));

            assertTrue(app.changes("""
                {"changes":[{"op":"taxonomy.create","input":{"template":"nope"}}]}""", 422)
                .get("detail").asText().contains("industry-gics"));
        }
    }

    @Test
    void orderCopyAndRebalancingSwitchSurviveTheFile() throws Exception {
        try (TestApp app = TestApp.start(tempDir)) {
            String sec = app.get("/api/v1/files/sample/holdings").get("holdings").get(0).get("securityUuid").asText();
            JsonNode res = app.changes("""
                {"changes":[
                  {"op":"taxonomy.create","ref":"$tax","input":{"name":"Risk"}},
                  {"op":"category.create","ref":"$b","input":{"taxonomyId":"$tax","name":"B"}},
                  {"op":"category.create","ref":"$a","input":{"taxonomyId":"$tax","name":"A"}},
                  {"op":"taxonomy.assign","input":{"taxonomyId":"$tax","assignments":[
                    {"uuid":"%s","categories":[{"categoryId":"$b"}]}]}},
                  {"op":"taxonomy.setRebalancing","input":{"taxonomyId":"$tax","vehicles":[{"uuid":"%s","used":false}]}},
                  {"op":"category.sort","input":{"taxonomyId":"$tax","by":"NAME"}},
                  {"op":"taxonomy.copy","input":{"id":"$tax","name":"Risk 2"}}
                ]}""".formatted(sec, sec), 200);
            String copy = res.get("results").get(6).get("uuid").asText();
            List<String> ids = new ArrayList<>();
            app.get("/api/v1/files/sample/taxonomy-structure").get("taxonomies").forEach(t -> ids.addFirst(t.get("id").asText()));
            assertEquals(copy, ids.getFirst());
            app.changes("{\"changes\":[{\"op\":\"taxonomy.reorder\",\"input\":{\"ids\":[\"" + String.join("\",\"", ids) + "\"]}}]}", 200);

            Client saved = new PortfolioClientAdapter().load(tempDir.resolve("sample.xml"), null);
            assertEquals(ids, saved.getTaxonomies().stream().map(Taxonomy::getId).toList());
            Taxonomy reloaded = saved.getTaxonomies().getFirst();
            assertEquals(List.of("A", "B"), reloaded.getRoot().getChildren().stream().map(Classification::getName).toList());
            assertFalse(reloaded.isUsedForRebalancing(reloaded.getRoot().getChildren().get(1).getAssignments().getFirst().getInvestmentVehicle()));
        }
    }

    private static JsonNode taxonomy(TestApp app, String id) throws Exception {
        for (JsonNode t : app.get("/api/v1/files/sample/taxonomies").get("taxonomies")) {
            if (id.equals(t.get("id").asText())) return t;
        }
        return null;
    }
}
