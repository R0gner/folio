package dev.folio;

import static org.junit.jupiter.api.Assertions.assertEquals;

import java.nio.file.Path;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/** #344: FOLIO_READ_ONLY also blocks quote-source credentials, prefs import and the PP login. */
class ReadOnlyQuoteSourcesTest {

    @TempDir
    Path tempDir;

    @Test
    void readOnlyRefusesCredentialWrites() throws Exception {
        try (TestApp app = TestApp.start(tempDir, true)) {
            assertEquals(403, app.send("PUT", "/api/v1/quote-sources/EODHISTORICALDATA/keys",
                "{\"keys\":{\"EOD_HISTORICAL_DATA_API_KEY\":\"FAKE\"}}").statusCode());
            assertEquals(403, app.send("DELETE", "/api/v1/quote-sources/EODHISTORICALDATA/keys", null).statusCode());
            assertEquals(403, app.send("POST", "/api/v1/quote-sources/import-prefs", "x").statusCode());
            assertEquals(403, app.send("POST", "/api/v1/quote-sources/pp/login", null).statusCode());
            assertEquals(403, app.send("POST", "/api/v1/quote-sources/pp/logout", null).statusCode());
            assertEquals(403, app.send("POST", "/api/v1/notices/errors/resolve", null).statusCode());
            assertEquals(403, app.send("POST", "/api/v1/notices/errors/some-id/resolve", null).statusCode());
            assertEquals(200, app.send("GET", "/api/v1/quote-sources", null).statusCode());
        }
    }

    @Test
    void securitySearchLimitIsValidated() throws Exception {
        try (TestApp app = TestApp.start(tempDir)) {
            assertEquals(400, app.send("GET", "/api/v1/search/securities?q=x&limit=0", null).statusCode());
            assertEquals(400, app.send("GET", "/api/v1/search/securities?q=x&limit=1001", null).statusCode());
        }
    }
}
