package dev.folio;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.sun.net.httpserver.HttpServer;
import dev.folio.FakeSearch.Item;
import dev.folio.FakeSearch.Source;
import dev.folio.core.PortfolioClientAdapter;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.time.Duration;
import java.time.LocalDate;
import java.util.List;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.model.SecurityProperty;
import name.abuchen.portfolio.money.Values;
import name.abuchen.portfolio.online.QuoteFeed;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.junit.jupiter.api.io.TempDir;

/** {@code instrument.setQuoteSource} end to end: search by the security, set the source, reload with PP. */
@Timeout(120)
class SetQuoteSourceTest {

    private static final String FUND = "LU0000000001";
    private static final LocalDate DAY = LocalDate.now().minusDays(10);

    @TempDir
    Path tempDir;

    private HttpServer feed;
    private TestApp app;

    @BeforeEach
    void start() throws Exception {
        feed = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        page("/quotes", "<tr><td>" + DAY.minusYears(1) + "</td><td>90.00</td></tr><tr><td>" + DAY + "</td><td>101.50</td></tr><tr><td>"
            + DAY.plusDays(1) + "</td><td>102.25</td></tr>");
        page("/empty", "");
        feed.start();
        String url = "http://127.0.0.1:" + feed.getAddress().getPort();
        app = TestApp.startWithSearch(tempDir, List.of(
            Source.of("LOCAL", item("FUND.DE", "XETR", "EUR", url + "/quotes"), item("FUND.US", "XNYS", "USD", url + "/quotes"),
                item("FUND.F", "XFRA", "EUR", url + "/empty")).open()));
    }

    private static Item item(String ticker, String exchange, String currency, String url) {
        return new Item("Fund as the source calls it", ticker, FUND, "A0TEST", "mutual fund", exchange, currency, "GENERIC_HTML_TABLE", url, List.of());
    }

    private void page(String path, String rows) {
        byte[] html = ("<html><body><table><tr><th>Date</th><th>Close</th></tr>" + rows + "</table></body></html>").getBytes(StandardCharsets.UTF_8);
        feed.createContext(path, exchange -> {
            exchange.getResponseHeaders().add("Content-Type", "text/html; charset=utf-8");
            exchange.sendResponseHeaders(200, html.length);
            exchange.getResponseBody().write(html);
            exchange.close();
        });
    }

    @AfterEach
    void stop() {
        app.close();
        feed.stop(0);
    }

    /** A security in EUR that Yahoo gives the live quote for, with one close on {@link #DAY}. */
    private String security(double close) throws Exception {
        String uuid = app.changes("{\"changes\":[{\"op\":\"instrument.create\",\"input\":{\"name\":\"My fund\",\"isin\":\"" + FUND
            + "\",\"ticker\":\"OLD.DE\",\"currency\":\"EUR\",\"latestFeed\":\"YAHOO\",\"note\":\"mine\"}}]}", 200)
            .get("results").get(0).get("uuid").asText();
        app.changes("{\"changes\":[{\"op\":\"instrument.setPrices\",\"input\":{\"uuid\":\"" + uuid + "\",\"prices\":["
            + "{\"date\":\"" + DAY.minusYears(1) + "\",\"close\":77},{\"date\":\"" + DAY + "\",\"close\":" + close + "}]}}]}", 200);
        return uuid;
    }

    private JsonNode set(String uuid, String ticker, int status) throws Exception {
        JsonNode hit = app.get("/api/v1/files/sample/search/securities/s~" + uuid).get("hit");
        assertEquals(uuid, hit.get("securityUuid").asText());
        for (JsonNode l : hit.get("listings")) {
            if (!ticker.equals(l.get("ticker").asText())) continue;
            return app.changes("{\"changes\":[{\"op\":\"instrument.setQuoteSource\",\"input\":{\"uuid\":\"" + uuid
                + "\",\"offer\":\"" + l.get("offers").get(0).get("id").asText() + "\"}}]}", status);
        }
        throw new AssertionError("no listing " + ticker);
    }

    private Security onDisk(String uuid) {
        try {
            return new PortfolioClientAdapter().load(tempDir.resolve("sample.xml"), null).getSecurities().stream()
                .filter(s -> s.getUUID().equals(uuid)).findFirst().orElseThrow();
        } catch (IOException e) {
            throw new AssertionError(e);
        }
    }

    private static List<Double> closes(Security s) {
        return s.getPrices().stream().map(p -> p.getValue() / Values.Quote.divider()).toList();
    }

    @Test
    void theSourceChangesAndEverythingElseStays() throws Exception {
        String uuid = security(100);
        assertTrue(set(uuid, "FUND.DE", 200).get("results").get(0).get("result").get("quotesPending").asBoolean());
        assertTrue(Poll.until(() -> onDisk(uuid).getPrices().size() == 3, Duration.ofSeconds(20)));

        Security s = onDisk(uuid);
        assertEquals("GENERIC_HTML_TABLE", s.getFeed());
        assertTrue(s.getFeedURL().endsWith("/quotes"));
        assertEquals("FUND.DE", s.getTickerSymbol());
        assertEquals("My fund", s.getName());
        assertEquals("mine", s.getNote());
        assertNull(s.getWkn());
        assertEquals("EUR", s.getCurrencyCode());
        // Like PP's own update: only the last stored close is taken from the source, older ones stay.
        assertEquals(List.of(77.0, 101.5, 102.25), closes(s));

        assertEquals("YAHOO", s.getLatestFeed());
        assertEquals("OLD.DE", s.getPropertyValue(SecurityProperty.Type.FEED, QuoteFeed.TICKER_SYMBOL_LATEST).orElse(null),
            "the live quote is still asked for by the ticker it was set up with");

        assertFalse(set(uuid, "FUND.DE", 200).get("changed").asBoolean());
    }

    @Test
    void quotesThatDoNotContinueTheStoredOnesAreRefused() throws Exception {
        String uuid = security(100);
        int backups = app.backupCount();
        JsonNode problem = set(uuid, "FUND.US", 422);
        assertEquals("search-currency-mismatch", problem.get("code").asText());
        assertEquals("USD", problem.get("params").get("expected").asText());
        assertEquals("quote-source-empty", set(uuid, "FUND.F", 422).get("code").asText());

        app.changes("{\"changes\":[{\"op\":\"instrument.setPrices\",\"input\":{\"uuid\":\"" + uuid + "\",\"prices\":[{\"date\":\""
            + DAY + "\",\"close\":1.01}]}}]}", 200);
        assertEquals("quote-source-price-differs", set(uuid, "FUND.DE", 422).get("code").asText());
        assertEquals(backups + 1, app.backupCount(), "only the price was written");
        assertEquals("MANUAL", onDisk(uuid).getFeed());
    }
}
