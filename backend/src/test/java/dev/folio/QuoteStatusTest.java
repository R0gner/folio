package dev.folio;

import static dev.folio.StubQuoteFeed.closes;
import static dev.folio.StubQuoteFeed.quote;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import dev.folio.StubQuoteFeed.Script;
import dev.folio.core.QuoteStatus;
import java.nio.file.Path;
import java.time.Instant;
import java.time.LocalDate;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;
import java.util.stream.StreamSupport;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.InvestmentPlan;
import name.abuchen.portfolio.model.Portfolio;
import name.abuchen.portfolio.model.PortfolioTransaction;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.model.SecurityPrice;
import name.abuchen.portfolio.model.Watchlist;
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
        QuoteStatus.SecurityQuoteStatus status = QuoteStatus.of(s, true, feed -> ready, error, TODAY);
        assertFalse(QuoteStatus.of(s, false, feed -> ready, error, TODAY).needsAttention(), "nobody needs its prices");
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
        assertEquals("manual", state(security("MANUAL", 900, 29), true, null));
        assertEquals("manual-old", state(security("MANUAL", 900, 30), true, null));
        assertEquals("manual-old", state(security(null, 30), true, null));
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
    void onlySecuritiesSomebodyNeedsCount() {
        Client client = new Client();
        Portfolio depot = new Portfolio("Depot");
        client.addPortfolio(depot);
        Map<String, Security> all = new LinkedHashMap<>();
        for (String name : List.of("held", "sold", "sold later", "watched", "planned", "abandoned plan", "rate", "never bought")) {
            Security s = new Security(name, "EUR");
            all.put(name, s);
            client.addSecurity(s);
        }
        book(depot, all.get("held"), PortfolioTransaction.Type.BUY, 5, 30);
        book(depot, all.get("held"), PortfolioTransaction.Type.SELL, 2, 20);
        book(depot, all.get("sold"), PortfolioTransaction.Type.BUY, 5, 30);
        book(depot, all.get("sold"), PortfolioTransaction.Type.SELL, 5, 20);
        book(depot, all.get("sold later"), PortfolioTransaction.Type.BUY, 5, 30);
        book(depot, all.get("sold later"), PortfolioTransaction.Type.SELL, 5, -10);
        Watchlist watchlist = new Watchlist();
        watchlist.addSecurity(all.get("watched"));
        client.addWatchlist(watchlist);
        client.addPlan(plan(depot, all.get("planned"), TODAY.plusDays(3)));
        client.addPlan(plan(depot, all.get("abandoned plan"), TODAY.minusYears(1)));
        all.get("rate").setTargetCurrencyCode("USD");

        assertEquals(Set.of("held", "sold later", "watched", "planned", "rate"),
            QuoteStatus.used(client, TODAY).stream().map(Security::getName).collect(Collectors.toSet()));
    }

    private static void book(Portfolio depot, Security s, PortfolioTransaction.Type type, long shares, int daysAgo) {
        depot.addTransaction(new PortfolioTransaction(TODAY.minusDays(daysAgo).atStartOfDay(), "EUR", 100, s, shares, type, 0, 0));
    }

    private static InvestmentPlan plan(Portfolio depot, Security s, LocalDate start) {
        InvestmentPlan plan = new InvestmentPlan(s.getName());
        plan.setType(InvestmentPlan.Type.PURCHASE_OR_DELIVERY);
        plan.setPortfolio(depot);
        plan.setSecurity(s);
        plan.setStart(start);
        plan.setInterval(1);
        return plan;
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
