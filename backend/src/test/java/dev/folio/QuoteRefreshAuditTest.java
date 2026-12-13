package dev.folio;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.sun.net.httpserver.HttpServer;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/** #125: a manual quote refresh that saves goes through the normal write path (snapshot + audit). */
class QuoteRefreshAuditTest {

    @TempDir
    Path tempDir;

    @Test
    void manualRefreshThatSavesCreatesSnapshotAndAuditEntryAndANoOpWritesNothing() throws Exception {
        HttpServer feed = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        feed.createContext("/quotes", exchange -> {
            byte[] html = """
                <html><body><table>
                <tr><th>Date</th><th>Close</th></tr>
                <tr><td>2026-12-01</td><td>101.50</td></tr>
                <tr><td>2026-12-02</td><td>102.25</td></tr>
                </table></body></html>""".getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().add("Content-Type", "text/html; charset=utf-8");
            exchange.sendResponseHeaders(200, html.length);
            exchange.getResponseBody().write(html);
            exchange.close();
        });
        feed.start();
        try (TestApp app = TestApp.startEmpty(tempDir)) {
            app.json("POST", "/api/v1/files", "{\"name\":\"Quotes\"}", 201);
            String feedUrl = "http://127.0.0.1:" + feed.getAddress().getPort() + "/quotes";
            app.json("POST", "/api/v1/files/quotes/changes", """
                {"changes":[{"op":"instrument.create","input":{"name":"Fund","currency":"EUR",
                  "feed":"GENERIC_HTML_TABLE","feedUrl":"%s"}}]}""".formatted(feedUrl), 200);
            int backupsBefore = app.get("/api/v1/files/quotes/backups").get("backups").size();
            int auditBefore = app.get("/api/v1/files/quotes/audit").get("entries").size();

            JsonNode first = app.json("POST", "/api/v1/files/quotes/quotes/refresh?source=web-ui", null, 200);
            assertTrue(first.get("saved").asBoolean(), first.toString());
            assertEquals(1, first.get("updatedSecurities").asInt(), first.toString());
            assertEquals(backupsBefore + 1, app.get("/api/v1/files/quotes/backups").get("backups").size());
            JsonNode entries = app.get("/api/v1/files/quotes/audit").get("entries");
            assertEquals(auditBefore + 1, entries.size());
            JsonNode entry = entries.get(0);
            assertEquals("QUOTES_REFRESHED", entry.get("action").asText());
            assertEquals("web-ui", entry.get("source").asText());
            assertFalse(entry.get("backupId").isNull());

            // Same prices again: nothing new, so no snapshot, no audit entry, no save.
            JsonNode second = app.json("POST", "/api/v1/files/quotes/quotes/refresh", null, 200);
            assertFalse(second.get("saved").asBoolean(), second.toString());
            assertEquals(first.get("revision").asLong(), second.get("revision").asLong());
            assertEquals(backupsBefore + 1, app.get("/api/v1/files/quotes/backups").get("backups").size());
            assertEquals(auditBefore + 1, app.get("/api/v1/files/quotes/audit").get("entries").size());
        } finally {
            feed.stop(0);
        }
    }
}
