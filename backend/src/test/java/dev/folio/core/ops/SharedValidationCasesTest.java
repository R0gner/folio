package dev.folio.core.ops;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.nio.file.Files;
import java.nio.file.Path;
import org.junit.jupiter.api.Test;

/**
 * The server side of frontend/src/lib/validationCases.json: what a form accepts and sends, the server accepts;
 * what a form refuses, the server refuses too when an API client sends it raw (#515, #516, #523, #527).
 */
class SharedValidationCasesTest {

    private static JsonNode cases() throws Exception {
        return new ObjectMapper().readTree(Files.readString(Path.of("../frontend/src/lib/validationCases.json")));
    }

    @Test
    void splitRatioAgreesWithTheForm() throws Exception {
        for (JsonNode c : cases().get("splitRatio")) {
            if (c.get("valid").asBoolean()) {
                String sent = c.get("sent").asText();
                assertEquals(true, InstrumentOps.isSplitRatio(sent), "form sends '" + sent + "', server must accept it");
            } else {
                String input = c.get("input").asText().trim();
                assertFalse(InstrumentOps.isSplitRatio(input), "form refuses '" + input + "', server must too");
            }
        }
    }
}
