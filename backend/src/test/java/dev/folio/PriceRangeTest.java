package dev.folio;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import dev.folio.core.PortfolioClientAdapter;
import dev.folio.core.PpNumberUtil;
import dev.folio.core.PriceRange;
import dev.folio.core.model.CoreModels.InstrumentDetail;
import dev.folio.core.ops.WatchlistOps;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalDate;
import name.abuchen.portfolio.math.AllTimeHigh;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.LatestSecurityPrice;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.model.SecurityPrice;
import name.abuchen.portfolio.model.Watchlist;
import name.abuchen.portfolio.money.Values;
import name.abuchen.portfolio.util.Interval;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

/** All-time high and price range per security against PP's own column figures. */
class PriceRangeTest {

    private static final PortfolioClientAdapter ADAPTER = new PortfolioClientAdapter();
    private static final LocalDate MONDAY = LocalDate.of(2024, 1, 8);

    @TempDir
    Path tempDir;

    @ParameterizedTest
    @ValueSource(strings = {"sample", "multi-currency", "retired"})
    void everySecurityMatchesPp(String file) throws Exception {
        Path source = tempDir.resolve(file + ".xml");
        if (file.equals("sample")) source = Path.of(System.getProperty("folio.fixtures.dir", "../fixtures"), "sample.xml");
        else Files.write(source, WriteHarness.presetXml(file));
        Client client = ADAPTER.load(source, null);
        int compared = 0;
        for (Security security : client.getSecurities()) {
            if (security.getPrices().isEmpty()) continue;
            LocalDate last = security.getPrices().get(security.getPrices().size() - 1).getDate();
            Interval period = Interval.of(last.minusYears(1), last.minusMonths(1));
            InstrumentDetail detail = ADAPTER.computeInstrumentDetail(
                file, client, security.getUUID(), "all", period.getStart(), period.getEnd(), "USD").orElseThrow();
            assertLikePp(new AllTimeHigh(security, period), detail.periodRange(), security.getName());
            assertLikePp(new AllTimeHigh(security, Interval.of(LocalDate.of(1900, 1, 1), period.getEnd())),
                detail.allTimeRange(), security.getName());
            compared++;
        }
        assertTrue(compared > 0);

        for (var item : ADAPTER.computeSecurityPerformance(file, client, "all", LocalDate.of(2020, 1, 1),
                LocalDate.of(2024, 1, 1), "EUR", "fifo").securities()) {
            Security security = client.getSecurities().stream()
                .filter(s -> s.getUUID().equals(item.securityUuid())).findFirst().orElseThrow();
            assertLikePp(new AllTimeHigh(security, Interval.of(LocalDate.of(2020, 1, 1), LocalDate.of(2024, 1, 1))),
                item.periodRange(), item.name());
            assertLikePp(new AllTimeHigh(security, Interval.of(LocalDate.of(1900, 1, 1), LocalDate.of(2024, 1, 1))),
                item.allTimeRange(), item.name());
        }
    }

    private static void assertLikePp(AllTimeHigh expected, PriceRange actual, String where) {
        if (expected.getHigh() == null) {
            assertNull(actual, where);
            return;
        }
        assertEquals(PpNumberUtil.quoteValue(expected.getHigh()), actual.high(), 1e-9, where);
        assertEquals(expected.getHighDate(), actual.highDate(), where);
        assertEquals(PpNumberUtil.quoteValue(expected.getLow()), actual.low(), 1e-9, where);
        assertEquals(expected.getLowDate(), actual.lowDate(), where);
        assertEquals(expected.getDistance(), actual.fromHigh(), 1e-7, where);
    }

    @Test
    void aSpanWithoutPricesHasNoRangeAndASinglePriceIsItsOwnHigh() {
        Security none = security();
        assertNull(PriceRange.allTime(none, MONDAY));

        Security zero = security(0);
        assertNull(PriceRange.allTime(zero, MONDAY), "PP's placeholder for no quote");

        Security one = security(100);
        assertEquals(new PriceRange(100, MONDAY, 100, MONDAY, 0), PriceRange.allTime(one, MONDAY));
        assertNull(PriceRange.allTime(one, MONDAY.minusDays(1)), "before the first price");
        assertNull(PriceRange.in(one, Interval.of(MONDAY, MONDAY.plusDays(5))), "the first day is the reference, not part of it");
    }

    @Test
    void theWatchlistCountsTheLatestQuote() {
        Security security = security(100, 200, 150);
        security.setLatest(new LatestSecurityPrice(MONDAY.plusDays(3), Values.Quote.factorize(250)));
        Security empty = security();
        Client client = new Client();
        client.addSecurity(security);
        client.addSecurity(empty);
        Watchlist list = new Watchlist();
        list.setName("Ideas");
        list.addSecurity(security);
        list.addSecurity(empty);
        client.addWatchlist(list);

        var entries = WatchlistOps.report("f", client).watchlists().get(0).securities();
        assertNotNull(entries.get(0).allTimeRange());
        assertEquals(250, entries.get(0).allTimeRange().high(), 1e-9);
        assertEquals(0, entries.get(0).allTimeRange().fromHigh(), 1e-9);
        assertNull(entries.get(1).allTimeRange());

        security.setLatest(new LatestSecurityPrice(MONDAY.plusDays(3), Values.Quote.factorize(120)));
        assertEquals(-0.4, WatchlistOps.report("f", client).watchlists().get(0).securities().get(0).allTimeRange().fromHigh(), 1e-9);
    }

    @Test
    void theListOfPricesFollowsTheDayAndNamesTheLimitReachedOrClosest() throws Exception {
        try (TestApp app = TestApp.start(tempDir)) {
            String prices = "/api/v1/files/sample/security-prices";
            JsonNode today = app.get(prices);
            JsonNode security = null;
            for (JsonNode s : today.get("securities")) if (security == null && !s.get("latestPrice").isNull()) security = s;
            String uuid = security.get("uuid").asText();
            double price = security.get("latestPrice").asDouble();
            assertTrue(security.get("limit").isNull());
            app.json("POST", "/api/v1/files/sample/changes", """
                {"changes":[
                  {"op":"attributeType.create","ref":"$far","input":{"name":"Far","target":"SECURITY","kind":"LIMIT_PRICE"}},
                  {"op":"attributeType.create","ref":"$near","input":{"name":"Near","target":"SECURITY","kind":"LIMIT_PRICE"}},
                  {"op":"attributes.set","input":{"uuid":"%s","values":{"$far":"< %s","$near":"> %s"}}}]}"""
                .formatted(uuid, plain(price * 0.5), plain(price * 1.1)), 200);
            assertEquals(">", entry(app.get(prices), uuid).get("limit").get("operator").asText(), "the closest");
            app.json("POST", "/api/v1/files/sample/changes", """
                {"changes":[{"op":"attributeType.create","ref":"$hit","input":{"name":"Hit","target":"SECURITY","kind":"LIMIT_PRICE"}},
                  {"op":"attributes.set","input":{"uuid":"%s","values":{"$hit":"> %s"}}}]}"""
                .formatted(uuid, plain(price * 0.2)), 200);
            assertTrue(entry(app.get(prices), uuid).get("limit").get("reached").asBoolean(), "a reached one comes first");

            LocalDate first = LocalDate.parse(security.get("allTimeRange").get("lowDate").asText());
            JsonNode then = app.get(prices + "?to=" + first);
            assertEquals(first.toString(), then.get("asOf").asText());
            JsonNode past = entry(then, uuid);
            assertEquals(first.toString(), past.get("latestPriceDate").asText());
            assertEquals(past.get("latestPrice").asDouble(), past.get("allTimeRange").get("low").asDouble(), 1e-9);
            assertTrue(LocalDate.parse(past.get("allTimeRange").get("highDate").asText()).compareTo(first) <= 0);
        }
    }

    private static JsonNode entry(JsonNode report, String uuid) {
        for (JsonNode s : report.get("securities")) if (s.get("uuid").asText().equals(uuid)) return s;
        throw new AssertionError(uuid);
    }

    private static String plain(double value) {
        return java.math.BigDecimal.valueOf(value).setScale(4, java.math.RoundingMode.HALF_UP).toPlainString();
    }

    private static Security security(double... prices) {
        Security security = new Security("Test", "EUR");
        for (int i = 0; i < prices.length; i++) {
            security.addPrice(new SecurityPrice(MONDAY.plusDays(i), Values.Quote.factorize(prices[i])));
        }
        return security;
    }
}
