package dev.folio;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.sun.net.httpserver.HttpServer;
import dev.folio.core.PortfolioClientAdapter;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Optional;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.model.SecurityProperty;
import name.abuchen.portfolio.money.Values;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/** Feed properties (JSON paths and the like): tested before saving, stored under PP's names, used by PP's feed. */
class FeedSettingsTest {

    @TempDir
    Path tempDir;

    private HttpServer server;
    private TestApp app;
    private String url;

    @BeforeEach
    void start() throws Exception {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        json("/closes", "{\"data\":[{\"d\":\"02.01.2026\",\"c\":1050},{\"d\":\"05.01.2026\",\"c\":1125}]}");
        json("/latest", "{\"time\":\"2026-01-06\",\"last\":11.4}");
        server.start();
        url = "http://127.0.0.1:" + server.getAddress().getPort();
        app = TestApp.start(tempDir);
    }

    private void json(String path, String body) {
        byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
        server.createContext(path, exchange -> {
            exchange.getResponseHeaders().add("Content-Type", "application/json");
            exchange.sendResponseHeaders(200, bytes.length);
            exchange.getResponseBody().write(bytes);
            exchange.close();
        });
    }

    @AfterEach
    void stop() {
        app.close();
        server.stop(0);
    }

    private String settings() {
        return "\"feed\":\"GENERIC-JSON\",\"feedUrl\":\"" + url + "/closes\",\"latestFeed\":\"GENERIC-JSON\",\"latestFeedUrl\":\"" + url
            + "/latest\",\"feedProperties\":{\"GENERIC-JSON-DATE\":\"$.data[*].d\",\"GENERIC-JSON-CLOSE\":\" $.data[*].c \","
            + "\"GENERIC-JSON-DATE-FORMAT\":\"dd.MM.yyyy\",\"GENERIC-JSON-FACTOR\":\"0.01\","
            + "\"GENERIC-JSON-DATE-LATEST\":\"$.time\",\"GENERIC-JSON-CLOSE-LATEST\":\"$.last\"}";
    }

    @Test
    void jsonPathsAreTestedThenSavedUnderPpsNames() throws Exception {
        Path file = tempDir.resolve("sample.xml");
        byte[] before = Files.readAllBytes(file);
        JsonNode test = app.json("POST", "/api/v1/files/sample/instruments/test-feed", "{" + settings() + "}", 200);
        assertEquals(0, test.get("errors").size(), test.toString());
        assertEquals(2, test.get("priceCount").asInt());
        assertEquals(11.25, test.get("lastPrices").get(1).get("close").asDouble());
        assertEquals("2026-01-06", test.get("latest").get("price").get("date").asText());
        assertEquals(11.4, test.get("latest").get("price").get("close").asDouble());
        assertEquals(new String(before, StandardCharsets.UTF_8), Files.readString(file), "a test writes nothing");

        String uuid = app.changes("{\"changes\":[{\"op\":\"instrument.create\",\"input\":{\"name\":\"JSON AG\",\"currency\":\"EUR\",\"fetchQuotes\":true,"
            + settings() + "}}]}", 200).get("results").get(0).get("uuid").asText();
        Security s = onDisk(uuid);
        assertEquals(Optional.of("$.data[*].c"), property(s, "GENERIC-JSON-CLOSE"));
        assertEquals(Optional.of("$.last"), property(s, "GENERIC-JSON-CLOSE-LATEST"));
        assertEquals(2, s.getPrices().size());
        assertEquals(11.4, s.getLatest().getValue() / Values.Quote.divider());
        assertEquals("dd.MM.yyyy", metadata(uuid).get("feedProperties").get("GENERIC-JSON-DATE-FORMAT").asText());

        JsonNode cleared = app.changes(update(uuid, "{\"GENERIC-JSON-FACTOR\":\"\"}"), 200);
        assertTrue(cleared.get("changed").asBoolean());
        assertEquals(Optional.empty(), property(onDisk(uuid), "GENERIC-JSON-FACTOR"));
        assertEquals(Optional.of("$.data[*].d"), property(onDisk(uuid), "GENERIC-JSON-DATE"), "properties not named stay");
        assertFalse(app.changes(update(uuid, "{\"GENERIC-JSON-FACTOR\":\"\"}"), 200).get("changed").asBoolean());
    }

    @Test
    void unknownPropertiesAndValuesAreRefused() throws Exception {
        String uuid = app.get("/api/v1/files/sample/instruments").get("instruments").get(0).get("uuid").asText();
        assertTrue(app.changes(update(uuid, "{\"GENERIC-JSON-CLOSES\":\"$.c\"}"), 422).get("detail").asText().contains("GENERIC-JSON-CLOSE"));
        assertTrue(app.changes(update(uuid, "{\"SIFTINGASSETCLASS\":\"bonds\"}"), 422).get("detail").asText().contains("stocks"));
    }

    private static String update(String uuid, String properties) {
        return "{\"changes\":[{\"op\":\"instrument.update\",\"input\":{\"uuid\":\"" + uuid + "\",\"feedProperties\":" + properties + "}}]}";
    }

    private JsonNode metadata(String uuid) throws Exception {
        for (JsonNode i : app.get("/api/v1/files/sample/instruments").get("instruments")) {
            if (uuid.equals(i.get("uuid").asText())) return i;
        }
        throw new AssertionError("no instrument " + uuid);
    }

    private Security onDisk(String uuid) throws Exception {
        return new PortfolioClientAdapter().load(tempDir.resolve("sample.xml"), null).getSecurities().stream()
            .filter(s -> s.getUUID().equals(uuid)).findFirst().orElseThrow();
    }

    private static Optional<String> property(Security s, String name) {
        return s.getPropertyValue(SecurityProperty.Type.FEED, name);
    }
}
