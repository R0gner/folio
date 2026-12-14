package dev.folio;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import java.nio.file.Path;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/** GET /taxonomy-structure: the classification mask's read model (tree, weights, every assignment). */
class TaxonomyStructureTest {

    @TempDir
    Path tempDir;

    @Test
    void createdCategoryAndAssignmentShowInTheStructure() throws Exception {
        try (TestApp app = TestApp.start(tempDir)) {
            String sec = app.get("/api/v1/files/sample/holdings").get("holdings").get(0).get("securityUuid").asText();
            JsonNode res = app.changes("""
                {"changes":[
                  {"op":"taxonomy.create","ref":"$t","input":{"name":"Mask test"}},
                  {"op":"category.create","ref":"$c","input":{"taxonomyId":"$t","name":"Growth","color":"#112233","note":"n"}},
                  {"op":"taxonomy.assign","input":{"taxonomyId":"$t","assignments":[
                    {"uuid":"%s","categories":[{"categoryId":"$c","weight":5000}]}]}}]}""".formatted(sec), 200);
            String taxonomyId = res.get("results").get(0).get("uuid").asText();

            JsonNode taxonomy = null;
            for (JsonNode t : app.get("/api/v1/files/sample/taxonomy-structure").get("taxonomies")) {
                if (t.get("id").asText().equals(taxonomyId)) taxonomy = t;
            }
            assertTrue(taxonomy != null, "new taxonomy listed");
            JsonNode growth = taxonomy.get("categories").get(0);
            assertEquals("Growth", growth.get("name").asText());
            assertEquals("#112233", growth.get("color").asText());
            assertEquals("n", growth.get("note").asText());
            assertEquals(10000, growth.get("weight").asInt());
            assertEquals(sec, growth.get("assignments").get(0).get("uuid").asText());
            assertEquals(5000, growth.get("assignments").get(0).get("weight").asInt());
            assertEquals("SECURITY", growth.get("assignments").get(0).get("kind").asText());
        }
    }
}
