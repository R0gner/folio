package dev.folio;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Arrays;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/** #224: a file broken by an external edit shows a notice and refuses writes with its own code. */
class UnreadableFileNoticeTest {

    @TempDir
    Path tempDir;

    @Test
    void externallyBrokenFileShowsNoticeAndWritesGetFileUnreadableUntilItLoadsAgain() throws Exception {
        try (TestApp app = TestApp.start(tempDir)) {
            Path file = tempDir.resolve("sample.xml");
            byte[] good = Files.readAllBytes(file);
            Files.write(file, Arrays.copyOf(good, good.length / 2));
            app.registry.loadOrReloadFile(file);

            JsonNode notices = app.get("/api/v1/notices").get("notices");
            JsonNode notice = null;
            for (JsonNode n : notices) if (n.get("kind").asText().equals("file-unreadable")) notice = n;
            assertTrue(notice != null, notices.toString());
            assertEquals("sample.xml", notice.get("sourceName").asText());
            assertEquals("sample", notice.get("items").get(0).get("fileId").asText());
            // Folio keeps serving the last loaded state.
            assertEquals(200, app.send("GET", "/api/v1/files/sample/overview", null).statusCode());

            JsonNode conflict = app.changes("""
                {"changes":[{"op":"watchlist.create","input":{"name":"wl-x","securityUuids":[]}}]}""", 409);
            assertEquals("file-unreadable", conflict.get("code").asText(), conflict.toString());

            Files.write(file, good);
            app.registry.loadOrReloadFile(file);
            for (JsonNode n : app.get("/api/v1/notices").get("notices")) {
                assertTrue(!n.get("kind").asText().equals("file-unreadable"), n.toString());
            }
            app.changes("""
                {"changes":[{"op":"watchlist.create","input":{"name":"wl-x","securityUuids":[]}}]}""", 200);
        }
    }
}
