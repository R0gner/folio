package dev.folio;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import dev.folio.core.CodedException;
import dev.folio.core.PortfolioClientAdapter;
import dev.folio.service.PortfolioRegistry;
import java.io.IOException;
import java.net.URI;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneId;
import java.util.EnumSet;
import java.util.Map;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.ClientFactory;
import name.abuchen.portfolio.model.SaveFlag;
import org.eclipse.core.runtime.NullProgressMonitor;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/** Password protected files: listed as locked, opened with a password that Folio keeps in memory only. */
class LockedFilesTest {

    private static final String SECRET = "correct horse";
    private static final String UNLOCK = "/api/v1/files/private/unlock";
    private static final String WATCHLIST = """
        {"changes":[{"op":"watchlist.create","input":{"name":"wl-x","securityUuids":[]}}]}""";

    @TempDir
    Path dir;

    private Path encrypted(String name, String password, SaveFlag aes) throws IOException {
        Client client = ClientFactory.load(TestApp.sampleFixture().toFile(), null, new NullProgressMonitor());
        Path file = dir.resolve(name);
        ClientFactory.saveAs(client, file.toFile(), password.toCharArray(),
            EnumSet.of(SaveFlag.ENCRYPTED, SaveFlag.BINARY, aes));
        return file;
    }

    private static String body(String password) {
        return "{\"password\":\"" + password + "\"}";
    }

    /** Key length PP wrote into the header, after the 9 bytes of the signature: 1 = AES-256. */
    private static int method(Path file) throws IOException {
        return Files.readAllBytes(file)[9];
    }

    @Test
    void aLockedFileIsListedAndOpensWithItsPasswordForEveryBrowser() throws Exception {
        encrypted("Private.portfolio", SECRET, SaveFlag.AES256);
        try (TestApp app = TestApp.start(dir)) {
            JsonNode files = app.get("/api/v1/files");
            assertEquals(1, files.get("files").size());
            assertEquals("[{\"id\":\"private\",\"name\":\"Private.portfolio\"}]", files.get("locked").toString());
            assertEquals("file-locked", app.json("GET", "/api/v1/files/private/overview", null, 423).get("code").asText());
            assertTrue(app.get("/api/v1/notices").get("notices").toString().contains("file-locked:private"));

            JsonNode wrong = app.json("POST", UNLOCK, body("nope"), 422);
            assertEquals("file-password-wrong", wrong.get("code").asText());
            assertEquals("private", app.json("POST", UNLOCK, body(SECRET), 200).get("id").asText());
            assertEquals(0, app.get("/api/v1/files").get("locked").size());
            assertFalse(app.get("/api/v1/notices").toString().contains("file-locked"));
            assertTrue(app.get("/api/v1/files/private/overview").has("kpis"));
            // The second browser still shows the dialog; what it sends no longer matters.
            app.json("POST", UNLOCK, body("nope"), 200);
        }
    }

    @Test
    void savingKeepsPasswordAndKeyLengthAndARestartLocksAgain() throws Exception {
        for (SaveFlag aes : new SaveFlag[] {SaveFlag.AES128, SaveFlag.AES256}) {
            Path file = encrypted("Private.portfolio", SECRET, aes);
            int method = method(file);
            try (TestApp app = TestApp.start(dir)) {
                app.json("POST", UNLOCK, body(SECRET), 200);
                app.json("POST", "/api/v1/files/private/changes", WATCHLIST, 200);
            }
            assertEquals(method, method(file), aes + " must stay");
            assertEquals(1, new PortfolioClientAdapter().load(file, SECRET.toCharArray()).getWatchlists().stream()
                .filter(w -> w.getName().equals("wl-x")).count());
            try (TestApp app = TestApp.start(dir)) {
                assertEquals(1, app.get("/api/v1/files").get("locked").size());
            }
        }
    }

    @Test
    void readOnlyOpensFilesTooAndNeverWrites() throws Exception {
        Path file = encrypted("Private.portfolio", SECRET, SaveFlag.AES256);
        byte[] before = Files.readAllBytes(file);
        try (TestApp app = TestApp.start(dir, true)) {
            app.json("POST", UNLOCK, body(SECRET), 200);
            app.json("POST", "/api/v1/files/private/changes", WATCHLIST, 403);
        }
        assertArrayEquals(before, Files.readAllBytes(file));
    }

    @Test
    void noAnswerRepeatsWhatWasSent() throws Exception {
        encrypted("Private.portfolio", SECRET, SaveFlag.AES256);
        try (TestApp app = TestApp.start(dir)) {
            for (String sent : new String[] {"hunter2", "\"hunter2\"", "{\"password\":\"hunter2\"", "{\"hunter2\":1}",
                "{\"password\":{\"hunter2\":1}}", body("hunter2")}) {
                HttpResponse<String> res = app.send("POST", UNLOCK, sent);
                assertTrue(res.statusCode() == 400 || res.statusCode() == 422, res.statusCode() + " for " + sent);
                assertFalse(res.body().contains("hunter2"), res.body());
            }
            app.json("POST", UNLOCK, body(SECRET), 200);
            app.json("POST", "/api/v1/files/private/changes", WATCHLIST, 200);
        }
        try (var left = Files.walk(dir)) {
            for (Path p : left.filter(Files::isRegularFile).toList()) {
                String content = Files.readString(p, StandardCharsets.ISO_8859_1);
                assertFalse(content.contains(SECRET) || content.contains("hunter2"), p + " holds a password");
            }
        }
    }

    @Test
    void aLockedFileIsDownloadedAsItIsAndDeletedWithACopyKept() throws Exception {
        Path file = encrypted("Private.portfolio", SECRET, SaveFlag.AES256);
        try (TestApp app = TestApp.start(dir)) {
            app.json("POST", UNLOCK, body(SECRET), 200);
            app.json("POST", "/api/v1/files/private/changes", WATCHLIST, 200);
        }
        byte[] stored = Files.readAllBytes(file);
        try (TestApp app = TestApp.start(dir)) {
            HttpResponse<byte[]> download = app.http.send(
                HttpRequest.newBuilder(URI.create(app.base + "/api/v1/files/private/download")).build(),
                HttpResponse.BodyHandlers.ofByteArray());
            assertEquals(200, download.statusCode());
            assertArrayEquals(stored, download.body());

            JsonNode backups = app.get("/api/v1/files/private/backups").get("backups");
            assertEquals(1, backups.size());
            assertTrue(backups.get(0).path("trigger").isMissingNode() || backups.get(0).get("trigger").isNull(),
                "the log says what is in the file");
            assertEquals("file-locked", app.json("GET", "/api/v1/files/private/audit", null, 423).get("code").asText());

            app.json("DELETE", "/api/v1/files/private?expectedRevision=99", null, 409);
            JsonNode deleted = app.json("DELETE", "/api/v1/files/private", null, 200);
            assertEquals(2, deleted.get("keptBackupsCount").asInt());
            assertFalse(Files.exists(file));
            assertEquals(0, app.get("/api/v1/files").get("locked").size());
            assertEquals(404, app.send("GET", "/api/v1/files/private/download", null).statusCode());
            try (var kept = Files.walk(dir.resolve("backups/_deleted"))) {
                Path copy = kept.filter(p -> p.endsWith(deleted.get("preDeleteSnapshotId").asText())).findFirst().orElseThrow();
                assertArrayEquals(stored, Files.readAllBytes(copy));
            }
            // Another file of that name starts anew.
            encrypted("Private.portfolio", SECRET, SaveFlag.AES256);
            app.registry.loadOrReloadFile(file);
            assertEquals(0, app.get("/api/v1/files/private/backups").get("backups").size());
            app.json("POST", UNLOCK, body(SECRET), 200);
        }
    }

    @Test
    void readOnlyKeepsALockedFile() throws Exception {
        Path file = encrypted("Private.portfolio", SECRET, SaveFlag.AES256);
        try (TestApp app = TestApp.start(dir, true)) {
            app.json("DELETE", "/api/v1/files/private", null, 403);
        }
        assertTrue(Files.exists(file));
    }

    @Test
    void fiveWrongPasswordsInARowCostAMinute() throws Exception {
        encrypted("Private.portfolio", SECRET, SaveFlag.AES256);
        Instant[] now = {Instant.parse("2026-01-01T00:00:00Z")};
        Clock clock = new Clock() {
            @Override public ZoneId getZone() { return ZoneId.of("UTC"); }
            @Override public Clock withZone(ZoneId zone) { return this; }
            @Override public Instant instant() { return now[0]; }
        };
        try (PortfolioRegistry registry = new PortfolioRegistry(dir, new PortfolioClientAdapter(), Map.of(), clock)) {
            registry.scanDirectory();
            for (int i = 0; i < 5; i++) assertEquals("file-password-wrong", code(registry, "nope"));
            assertEquals("file-password-attempts", code(registry, SECRET), "also the right one has to wait");
            now[0] = now[0].plusSeconds(61);
            assertEquals("file-password-wrong", code(registry, "nope"));
            assertEquals("file-password-attempts", code(registry, "nope"), "no five new tries");
            now[0] = now[0].plusSeconds(61);
            assertEquals("private", registry.unlock("private", SECRET.toCharArray()).id());
        }
    }

    private static String code(PortfolioRegistry registry, String password) {
        return assertThrows(CodedException.class, () -> registry.unlock("private", password.toCharArray())).code().id();
    }

    @Test
    void aPasswordChangedOutsideFolioLocksTheFileAndARemovedOneOpensIt() throws Exception {
        Path file = encrypted("Private.portfolio", SECRET, SaveFlag.AES256);
        try (PortfolioRegistry registry = new PortfolioRegistry(dir, new PortfolioClientAdapter(), Map.of())) {
            registry.scanDirectory();
            long first = registry.unlock("private", SECRET.toCharArray()).revision();

            encrypted("Private.portfolio", "another one", SaveFlag.AES256);
            registry.loadOrReloadFile(file);
            assertEquals("private", registry.lockedFiles().get(0).id());
            assertEquals("file-password-wrong", code(registry, SECRET));
            assertTrue(registry.unlock("private", "another one".toCharArray()).revision() > first,
                "browsers have to load the reports again");

            Client client = ClientFactory.load(TestApp.sampleFixture().toFile(), null, new NullProgressMonitor());
            new PortfolioClientAdapter().saveNew(client, file, false);
            registry.loadOrReloadFile(file);
            assertEquals(0, registry.lockedFiles().size());
            assertNull(registry.require("private").password(), "the next save must not bring the old password back");
            assertFalse(registry.summary("private").encrypted());

            encrypted("Private.portfolio", SECRET, SaveFlag.AES256);
            registry.loadOrReloadFile(file);
            assertEquals(1, registry.lockedFiles().size());
        }
    }

    @Test
    void aWrongConfiguredPasswordLocksTheFileInsteadOfHidingIt() throws Exception {
        encrypted("Private.portfolio", SECRET, SaveFlag.AES256);
        try (PortfolioRegistry registry = new PortfolioRegistry(dir, new PortfolioClientAdapter(),
            Map.of("Private.portfolio", "old".toCharArray()))) {
            registry.scanDirectory();
            assertEquals(1, registry.lockedFiles().size());
            assertEquals("private", registry.unlock("private", SECRET.toCharArray()).id());
        }
    }

    @Test
    void anEncryptedFileIsImportedWithItsPassword() throws Exception {
        Path file = encrypted("Private.portfolio", SECRET, SaveFlag.AES256);
        byte[] bytes = Files.readAllBytes(file);
        Files.delete(file);
        try (TestApp app = TestApp.start(dir)) {
            assertEquals("file-encrypted", TestApp.JSON.readTree(upload(app, bytes, null, 422)).get("code").asText());
            assertEquals("file-password-wrong", TestApp.JSON.readTree(upload(app, bytes, "nope", 422)).get("code").asText());
            assertFalse(Files.exists(file));
            assertEquals("private", TestApp.JSON.readTree(upload(app, bytes, SECRET, 201)).get("id").asText());
            assertEquals(0, app.get("/api/v1/files").get("locked").size());
            app.json("POST", "/api/v1/files/private/changes", WATCHLIST, 200);
        }
        assertTrue(new PortfolioClientAdapter().isEncrypted(file));
    }

    private static String upload(TestApp app, byte[] bytes, String password, int status) throws Exception {
        String boundary = "----FolioLockedFilesTest";
        var out = new java.io.ByteArrayOutputStream();
        if (password != null) {
            out.write(("--" + boundary + "\r\nContent-Disposition: form-data; name=\"password\"\r\n\r\n" + password + "\r\n")
                .getBytes(StandardCharsets.UTF_8));
        }
        out.write(("--" + boundary + "\r\nContent-Disposition: form-data; name=\"file\"; filename=\"Private.portfolio\"\r\n"
            + "Content-Type: application/octet-stream\r\n\r\n").getBytes(StandardCharsets.UTF_8));
        out.write(bytes);
        out.write(("\r\n--" + boundary + "--\r\n").getBytes(StandardCharsets.UTF_8));
        HttpResponse<String> res = app.http.send(HttpRequest.newBuilder(URI.create(app.base + "/api/v1/files/import"))
            .header("Content-Type", "multipart/form-data; boundary=" + boundary)
            .POST(HttpRequest.BodyPublishers.ofByteArray(out.toByteArray())).build(), HttpResponse.BodyHandlers.ofString());
        assertEquals(status, res.statusCode(), res.body());
        return res.body();
    }

    @Test
    void agentsSeeTheLockedFileAndAreToldToAskTheUserToOpenIt() throws Exception {
        encrypted("Private.portfolio", SECRET, SaveFlag.AES256);
        try (TestApp app = TestApp.start(dir)) {
            assertEquals("private", app.tool("folio_list_files", "{}").get("locked").get(0).get("id").asText());
            assertTrue(app.toolError("folio_list_holdings", "{\"fileId\":\"private\"}").contains("web UI"));
        }
    }
}
