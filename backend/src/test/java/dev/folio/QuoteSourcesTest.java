package dev.folio;

import static org.junit.jupiter.api.Assertions.*;

import com.fasterxml.jackson.databind.JsonNode;
import dev.folio.core.PpAccount;
import dev.folio.core.RedactingPrintStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.PrintStream;
import java.lang.reflect.Field;
import java.net.URI;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Base64;
import java.util.List;
import name.abuchen.portfolio.PortfolioLog;
import name.abuchen.portfolio.online.Factory;
import name.abuchen.portfolio.online.impl.EODHistoricalDataQuoteFeed;
import name.abuchen.portfolio.online.impl.PortfolioPerformanceFeed;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/** Quote source credentials: desktop prefs import, PP token storage, notices that clear when fixed. */
class QuoteSourcesTest {

    @TempDir
    Path dataDir;

    private static final String PREFS = """
        #Thu Dec 11 10:00:00 CET 2026
        EOD_HISTORICAL_DATA_API_KEY=demo-eod-1234
        CALENDAR=de
        eclipse.preferences.version=1
        """;

    @Test
    void ppFeedWithoutLoginRaisesANoticeUntilALoginExists() throws Exception {
        // PP's sample symbols work without login; one real symbol on the PP feed needs it.
        Path fixture = Path.of(System.getProperty("folio.fixtures.dir", "../fixtures"), "sample.xml");
        Files.writeString(dataDir.resolve("sample.xml"), Files.readString(fixture)
            .replace("<tickerSymbol>IQQY.DE</tickerSymbol>", "<tickerSymbol>IQQY.XX</tickerSymbol>")
            // Neither held nor watched: nobody misses its prices.
            .replace("<tickerSymbol>DTG.DE</tickerSymbol>", "<tickerSymbol>DTG.XX</tickerSymbol>"));
        try (TestApp app = TestApp.start(dataDir)) {
            JsonNode notices = app.get("/api/v1/notices");
            JsonNode pp = find(notices, "quote-source-missing:PP");
            assertNotNull(pp, notices.toString());
            assertEquals("warning", pp.get("severity").asText());
            assertEquals(1, pp.get("count").asInt());
            assertEquals("quote-sources", pp.get("action").asText());
            assertTrue(pp.get("message").asText().startsWith("1 security uses Portfolio Performance"), pp.toString());
            // the notice names the security that needs the login
            assertEquals(1, pp.get("items").size(), pp.toString());
            assertEquals("sample", pp.get("items").get(0).get("fileId").asText());
            assertFalse(pp.get("items").get(0).get("name").asText().isBlank());

            JsonNode status = app.get("/api/v1/quote-sources");
            JsonNode ppSource = source(status, "PP");
            assertFalse(ppSource.get("ready").asBoolean());
            assertEquals(pp.get("count").asInt(), ppSource.get("securities").asInt());
            assertFalse(status.get("ppAccount").get("loggedIn").asBoolean());

            // MCP sees the same notices
            JsonNode mcp = app.tool("folio_list_notices", "{}");
            assertNotNull(find(mcp, "quote-source-missing:PP"), mcp.toString());
        }
    }

    @Test
    void ppLoginCheckIsNotMistakenForAnApiKeySource() throws Exception {
        // Regression: POST /quote-sources/pp/check was matched by /{id}/check and answered
        // "quote-source-unknown" for id "pp", so the Check button on the PP account card always failed.
        try (TestApp app = TestApp.start(dataDir)) {
            JsonNode status = app.json("POST", "/api/v1/quote-sources/pp/check", null, 200);
            JsonNode account = status.get("ppAccount");
            assertEquals("NOT_LOGGED_IN", account.get("lastCheckResult").asText(), status.toString());
            assertFalse(account.get("lastCheckAt").isNull());

            // API key sources still use the parameterized route.
            app.json("POST", "/api/v1/quote-sources/NOPE/check", null, 422);
        }
    }

    @Test
    void prefsUploadAndMountedPrefsFileHandKeysToPpCore() throws Exception {
        try (TestApp app = TestApp.start(dataDir)) {
            // an unrelated file is rejected with a code the UI translates
            HttpResponse<String> rejected = upload(app, "CALENDAR=de\n");
            assertEquals(422, rejected.statusCode());
            assertEquals("prefs-no-keys", TestApp.JSON.readTree(rejected.body()).get("code").asText());

            HttpResponse<String> res = upload(app, PREFS);
            assertEquals(200, res.statusCode(), res.body());
            JsonNode result = TestApp.JSON.readTree(res.body());
            assertEquals(1, result.get("keys").asInt());
            assertEquals("EODHISTORICALDATA", result.get("imported").get(0).asText());
            assertEquals("demo-eod-1234", eodKey());

            JsonNode eod = source(app.get("/api/v1/quote-sources"), "EODHISTORICALDATA");
            assertTrue(eod.get("ready").asBoolean());
            assertEquals("••••1234", eod.get("keys").get(0).get("hint").asText());
            assertFalse(app.send("GET", "/api/v1/quote-sources", null).body().contains("demo-eod-1234"),
                "keys never leave the server");

            app.json("DELETE", "/api/v1/quote-sources/EODHISTORICALDATA/keys", null, 200);
            assertNull(eodKey());
            app.json("PUT", "/api/v1/quote-sources/EODHISTORICALDATA/keys",
                "{\"keys\":{\"EOD_HISTORICAL_DATA_API_KEY\":\"typed-5678\"}}", 200);
            assertEquals("typed-5678", eodKey());
        }
        // stored keys survive a restart; a prefs file next to the portfolio is imported at start
        Files.writeString(dataDir.resolve("name.abuchen.portfolio.ui.prefs"),
            PREFS.replace("demo-eod-1234", "mounted-9999"));
        try (TestApp app = TestApp.start(dataDir)) {
            assertEquals("mounted-9999", eodKey());
            assertTrue(app.get("/api/v1/quote-sources").get("prefsFile").get("present").asBoolean());
        }
    }

    @Test
    void aRejectedKeyRequestChangesNothing() throws Exception {
        try (TestApp app = TestApp.start(dataDir)) {
            app.json("PUT", "/api/v1/quote-sources/EODHISTORICALDATA/keys",
                "{\"keys\":{\"EOD_HISTORICAL_DATA_API_KEY\":\"first-1234\"}}", 200);
            JsonNode rejected = app.json("PUT", "/api/v1/quote-sources/EODHISTORICALDATA/keys",
                "{\"keys\":{\"EOD_HISTORICAL_DATA_API_KEY\":\"second-9999\",\"FOO\":\"x\"}}", 422);
            assertEquals("quote-source-unknown", rejected.get("code").asText());

            assertEquals("first-1234", eodKey());
            JsonNode eod = source(app.get("/api/v1/quote-sources"), "EODHISTORICALDATA");
            assertEquals("••••1234", eod.get("keys").get(0).get("hint").asText());
            app.json("PUT", "/api/v1/quote-sources/TWELVEDATA/keys", "{\"keys\":{\"TWELVEDATA_API_KEY\":\"td-0000\"}}", 200);
            assertFalse(Files.readString(dataDir.resolve("quote-sources").resolve("state.json")).contains("second-9999"));
        }
    }

    @Test
    void providerErrorsNeverCarryAStoredKey() {
        // EODHD echoes the request URL with ?api_token=...; the log, notices and refresh errors use this.
        dev.folio.core.QuoteSourceCatalog.apply("EOD_HISTORICAL_DATA_API_KEY", "SECRET-abcd1234");
        try {
            String masked = dev.folio.core.QuoteSourceCatalog.redact(
                "401 Unauthorized --> https://eodhistoricaldata.com/api/eod/X?api_token=SECRET-abcd1234&fmt=json");
            assertFalse(masked.contains("SECRET-abcd1234"), masked);
            assertTrue(masked.contains("api_token=••••1234"), masked);
        } finally {
            dev.folio.core.QuoteSourceCatalog.apply("EOD_HISTORICAL_DATA_API_KEY", null);
        }
        assertEquals("api_token=SECRET-abcd1234",
            dev.folio.core.QuoteSourceCatalog.redact("api_token=SECRET-abcd1234"), "a cleared key is no longer known");
    }

    /** PP's feeds log a latest quote they cannot load through PortfolioLog, which prints to the console itself. */
    @Test
    void errorsPpCoreLogsItselfNeverCarryAStoredKey() {
        PrintStream out = System.out;
        PrintStream err = System.err;
        ByteArrayOutputStream console = new ByteArrayOutputStream();
        dev.folio.core.QuoteSourceCatalog.apply("FINNHUB_API_KEY", "SECRET-abcd1234");
        try {
            System.setOut(new PrintStream(console, true, StandardCharsets.UTF_8));
            System.setErr(System.out);
            RedactingPrintStream.install();
            IOException e = new IOException("429 --> https://finnhub.io/api/v1/quote?token=SECRET-abcd1234&symbol=X");
            PortfolioLog.error(e);
            PortfolioLog.error(List.of(e));
            PortfolioLog.abbreviated(List.of(e));
        } finally {
            System.setOut(out);
            System.setErr(err);
            dev.folio.core.QuoteSourceCatalog.apply("FINNHUB_API_KEY", null);
        }
        String logged = console.toString(StandardCharsets.UTF_8);
        assertFalse(logged.contains("SECRET-abcd1234"), logged);
        assertTrue(logged.split("token=••••1234", -1).length > 3, logged);
    }

    @Test
    void ppTokenLivesInTheDataDirInPpsOwnFormat() throws Exception {
        Path tokenFile = dataDir.resolve("quote-sources").resolve("pp-token");
        Files.createDirectories(tokenFile.getParent());
        Files.writeString(tokenFile, Base64.getEncoder().encodeToString("refresh-abc".getBytes(StandardCharsets.UTF_8)));
        PpAccount account = new PpAccount(tokenFile);
        assertTrue(account.isLoggedIn());

        String url = account.startLogin();
        assertTrue(url.startsWith("https://accounts.portfolio-performance.info/"), url);
        assertTrue(url.contains("code_challenge="), url);
        assertThrows(dev.folio.core.CoreErrors.CoreValidationException.class,
            () -> account.completeLogin("http://localhost:49968/success?error=denied"));

        account.logout();
        assertFalse(account.isLoggedIn());
        assertFalse(Files.exists(tokenFile));
        assertNotNull(Factory.getQuoteFeed(PortfolioPerformanceFeed.class));
    }

    /**
     * Guard for PP core updates: every quote feed of the bundled core that takes an API key must be
     * in QuoteSourceCatalog, otherwise its securities would silently get no prices in Folio.
     */
    @Test
    void everyPpQuoteFeedWithAnApiKeyIsInTheCatalog() {
        java.util.List<String> missing = Factory.getQuoteFeedProvider().stream()
            .filter(f -> java.util.Arrays.stream(f.getClass().getMethods())
                .anyMatch(m -> m.getName().equals("setApiKey") && m.getParameterCount() == 1))
            .filter(f -> dev.folio.core.QuoteSourceCatalog.forFeed(f.getId()).isEmpty())
            .map(f -> f.getId() + " (" + f.getClass().getSimpleName() + ")")
            .toList();
        assertEquals(java.util.List.of(), missing,
            "PP core has quote feeds with an API key that QuoteSourceCatalog does not know; add them there "
                + "(preference key from PP's UIConstants.Preferences / Preference2EnvAddon)");
    }

    /** Every error code the UI may receive has a translation in each locale. */
    @Test
    void everyErrorCodeIsTranslated() throws Exception {
        Path i18n = Path.of(System.getProperty("folio.frontend.dir", "../frontend"), "src", "i18n");
        for (String locale : java.util.List.of("de", "en")) {
            JsonNode root = TestApp.JSON.readTree(i18n.resolve(locale + ".json").toFile());
            JsonNode errors = root.path("errors");
            for (dev.folio.core.ErrorCode code : dev.folio.core.ErrorCode.values()) {
                assertTrue(errors.hasNonNull(code.id()), locale + ".json lacks errors." + code.id());
            }
            JsonNode warnings = root.path("warnings");
            for (dev.folio.core.WarningCode code : dev.folio.core.WarningCode.values()) {
                assertTrue(warnings.hasNonNull(code.id()), locale + ".json lacks warnings." + code.id());
            }
        }
    }

    private static HttpResponse<String> upload(TestApp app, String content) throws Exception {
        HttpRequest req = HttpRequest.newBuilder(URI.create(app.base + "/api/v1/quote-sources/import-prefs"))
            .header("Content-Type", "application/octet-stream")
            .POST(HttpRequest.BodyPublishers.ofString(content)).build();
        return app.http.send(req, HttpResponse.BodyHandlers.ofString());
    }

    private static String eodKey() throws Exception {
        EODHistoricalDataQuoteFeed feed = Factory.getQuoteFeed(EODHistoricalDataQuoteFeed.class);
        Field f = EODHistoricalDataQuoteFeed.class.getDeclaredField("apiKey");
        f.setAccessible(true);
        return (String) f.get(feed);
    }

    private static JsonNode find(JsonNode list, String id) {
        for (JsonNode n : list.get("notices")) if (id.equals(n.get("id").asText())) return n;
        return null;
    }

    private static JsonNode source(JsonNode status, String id) {
        for (JsonNode n : status.get("sources")) if (id.equals(n.get("id").asText())) return n;
        throw new AssertionError("no source " + id + " in " + status);
    }
}
