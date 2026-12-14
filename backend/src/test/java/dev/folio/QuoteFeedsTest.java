package dev.folio;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/** GET /quote-feeds lists PP core's quote feeds for the securities mask. */
class QuoteFeedsTest {

    @TempDir
    Path tempDir;

    @Test
    void listsPpFeedsManualFirst() throws Exception {
        try (TestApp app = TestApp.start(tempDir)) {
            JsonNode feeds = app.get("/api/v1/quote-feeds").get("feeds");
            List<String> ids = new ArrayList<>();
            feeds.forEach(f -> ids.add(f.get("id").asText()));
            assertEquals("MANUAL", ids.get(0));
            assertTrue(ids.contains("YAHOO"));
            feeds.forEach(f -> assertEquals(
                f.get("id").asText().equals("GENERIC_HTML_TABLE") || f.get("id").asText().equals("GENERIC-JSON"),
                f.get("urlBased").asBoolean()));
        }
    }
}
