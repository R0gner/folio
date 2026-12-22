package dev.folio;

import static dev.folio.StubQuoteFeed.closes;
import static dev.folio.StubQuoteFeed.quote;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import dev.folio.StubQuoteFeed.Script;
import dev.folio.core.QuoteStatus;
import java.nio.file.Path;
import java.time.Instant;
import java.time.LocalDate;
import java.util.Map;
import java.util.stream.Collectors;
import java.util.stream.StreamSupport;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.model.SecurityPrice;
import name.abuchen.portfolio.online.FeedConfigurationException;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/** GET /files/{id}/quotes/status: which securities get closing prices, and what keeps the others from it. */
class QuoteStatusTest {

    private static final LocalDate TODAY = LocalDate.now();

    @TempDir
    Path tempDir;

    @BeforeAll
    static void install() {
        StubQuoteFeed.install();
    }

    @AfterAll
    static void uninstall() {
        StubQuoteFeed.uninstall();
    }

    /** With closes {@code daysAgo}, oldest first. */
    private static Security security(String feed, int... daysAgo) {
        Security s = new Security("ACME", "EUR");
        s.setFeed(feed);
        for (int days : daysAgo) s.addPrice(new SecurityPrice(TODAY.minusDays(days), 100));
        return s;
    }

    private static String state(Security s, boolean ready, String error) {
        QuoteStatus.SecurityQuoteStatus status = QuoteStatus.of(s, feed -> ready, error, TODAY);
        assertEquals(!status.state().equals("current") && !status.state().equals("manual"), status.needsAttention());
        return status.state();
    }

    @Test
    void oldPricesAreStaleByTheRhythmOfTheSource() {
        assertEquals("current", state(security("YAHOO", 10, 9, 8, 7), true, null));
        assertEquals("stale", state(security("YAHOO", 11, 10, 9, 8), true, null));
        assertEquals("current", state(security("EUROSTATHICP", 170, 140, 110, 80), true, null), "monthly");
        assertEquals("stale", state(security("EUROSTATHICP", 200, 170, 140, 100), true, null));
        assertEquals("stale", state(security("YAHOO"), true, null), "never loaded");
    }

    @Test
    void aFailureCountsOnceThePricesGetOld() {
        assertEquals("current", state(security("YAHOO", 3, 2), true, "HTTP 500"));
        assertEquals("error", state(security("YAHOO", 6, 5), true, "HTTP 500"));
        assertEquals("error", state(security("YAHOO"), true, "HTTP 500"));
    }

    @Test
    void missingSourcesAndCredentialsAreNamed() {
        assertEquals("manual", state(security("MANUAL", 900), true, null));
        assertEquals("no-source", state(security("MANUAL"), true, null));
        assertEquals("no-source", state(security(null), true, null));
        Security pp = security("PP", 1);
        pp.setTickerSymbol("ACME.NOT-A-SAMPLE");
        assertEquals("needs-login", state(pp, false, null));
        pp.setTickerSymbol("MBG.DE");
        assertEquals("current", state(pp, false, null), "PP's sample tickers need no login");
        assertEquals("needs-key", state(security("FINNHUB-CANDLE", 1), false, null));
    }

    @Test
    void reportsTheLastDownloadAndItsFailures() throws Exception {
        try (TestApp app = TestApp.start(tempDir)) {
            StringBuilder ops = new StringBuilder();
            for (String ticker : new String[] {"GOOD", "BAD"}) {
                StubQuoteFeed.script(ticker, Script.merge(closes(quote(TODAY.minusDays(1), 10)), null));
                ops.append(ops.isEmpty() ? "" : ",").append("{\"op\":\"instrument.create\",\"input\":{\"name\":\"").append(ticker)
                    .append("\",\"ticker\":\"").append(ticker).append("\",\"feed\":\"").append(StubQuoteFeed.ID).append("\"}}");
            }
            StubQuoteFeed.script("BAD", Script.merge(closes(), null).withCloses(() -> {
                throw new FeedConfigurationException("no such ticker");
            }));
            // Only the scripted securities: the sample's own feeds would go online.
            for (JsonNode i : app.get("/api/v1/files/sample/instruments").get("instruments")) {
                ops.append(",{\"op\":\"instrument.update\",\"input\":{\"uuid\":\"").append(i.get("uuid").asText()).append("\",\"retired\":true}}");
            }
            app.changes("{\"changes\":[" + ops + "]}", 200);
            JsonNode before = app.get("/api/v1/files/sample/quotes/status");
            assertTrue(before.get("lastRefresh").isNull());
            assertTrue(before.get("nextRefresh").isNull(), "no schedule in tests");
            assertEquals(2, before.get("securities").size(), "retired ones are left out");

            Instant start = Instant.now();
            app.json("POST", "/api/v1/files/sample/quotes/refresh", "", 200);
            JsonNode after = app.get("/api/v1/files/sample/quotes/status");
            assertTrue(!Instant.parse(after.get("lastRefresh").get("at").asText()).isBefore(start));
            assertEquals(1, after.get("lastRefresh").get("updated").asInt());
            assertEquals(1, after.get("lastRefresh").get("failed").asInt());
            Map<Object, Long> states = StreamSupport.stream(after.get("securities").spliterator(), false)
                .collect(Collectors.groupingBy(s -> s.get("state").asText() + ":" + s.get("error").asText(), Collectors.counting()));
            assertEquals(Map.of("current:null", 1L, "error:no such ticker", 1L), states);
        }
    }
}
