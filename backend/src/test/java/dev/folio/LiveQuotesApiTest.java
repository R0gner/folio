package dev.folio;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import dev.folio.core.PortfolioClientAdapter;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.stream.Collectors;
import java.util.stream.StreamSupport;
import name.abuchen.portfolio.model.Account;
import name.abuchen.portfolio.model.AccountTransaction;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.LatestSecurityPrice;
import name.abuchen.portfolio.model.Portfolio;
import name.abuchen.portfolio.model.PortfolioTransaction;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.model.SecurityPrice;
import name.abuchen.portfolio.model.TaxonomyTemplate;
import name.abuchen.portfolio.model.Watchlist;
import name.abuchen.portfolio.money.Values;
import name.abuchen.portfolio.online.Factory;
import name.abuchen.portfolio.online.QuoteFeed;
import name.abuchen.portfolio.online.QuoteFeedData;
import name.abuchen.portfolio.online.impl.YahooFinanceQuoteFeed;
import name.abuchen.portfolio.util.WebAccess.WebAccessException;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.junit.jupiter.api.io.TempDir;

/** {@code GET /files/{id}/live}: the day with live quotes, and a portfolio file that never notices. */
@Timeout(value = 120, threadMode = Timeout.ThreadMode.SEPARATE_THREAD)
class LiveQuotesApiTest {

    private static final LocalDate TODAY = LocalDate.now();
    private static final LocalDate YESTERDAY = TODAY.minusDays(1);
    private static final String API = "/api/v1/files/live";

    @TempDir
    Path dir;

    private final Client client = new Client();
    private final Account cash = new Account("Cash");
    private final Portfolio depot = new Portfolio("Depot");
    private final FakeYahoo yahoo = new FakeYahoo();

    /** Answers in Yahoo's format from a table; a ticker without a price is refused. */
    private static final class FakeYahoo extends YahooFinanceQuoteFeed {
        final Map<String, Double> prices = new ConcurrentHashMap<>();
        final Map<String, List<SecurityPrice>> closes = new ConcurrentHashMap<>();
        final AtomicInteger requests = new AtomicInteger();
        final Set<String> asked = ConcurrentHashMap.newKeySet();
        final long now = Instant.now().getEpochSecond();
        /** Minutes after the start of today and the price of each ticker then. */
        final List<Long> minutes = List.of(0L, 1L, 5L, 9L, 10L, 21L);
        final Map<String, List<Double>> courses = new ConcurrentHashMap<>();
        /** High and low the source states, instead of the price as high and no low. */
        final Map<String, List<Double>> ranges = new ConcurrentHashMap<>();
        final long dayStart = TODAY.atStartOfDay(ZoneId.systemDefault()).toEpochSecond();
        volatile long quotedAt = now;
        volatile long closesAt = now + 7200;
        /** Close of the day before as the quote itself states it. */
        volatile Double previousClose;
        volatile boolean closesBroken;
        volatile CountDownLatch closesLoading = new CountDownLatch(0);
        volatile boolean limited;

        @Override
        public String rpcLatestQuote(Security security) throws IOException {
            requests.incrementAndGet();
            asked.add(security.getTickerSymbol());
            Double price = prices.get(security.getTickerSymbol());
            if (limited) throw new WebAccessException("slow", 429, List.of(), "");
            if (price == null) throw new WebAccessException("gone", 404, List.of(), "");
            List<Double> range = ranges.getOrDefault(security.getTickerSymbol(), List.of(price));
            String low = range.size() > 1 ? "\"regularMarketDayLow\":" + range.get(1) + "," : "";
            if (previousClose != null) low += "\"previousClose\":" + previousClose + ",";
            return """
                {"chart":{"result":[{"meta":{%s"currency":"EUR","exchangeTimezoneName":"%s","regularMarketTime":%d,\
                "regularMarketPrice":%s,"regularMarketDayHigh":%s,"regularMarketVolume":5,"currentTradingPeriod":{"regular":{"start":%d,"end":%d}}},\
                "timestamp":%s,"indicators":{"quote":[{"close":%s}]}}],"error":null}}""".formatted(low, ZoneId.systemDefault().getId(), quotedAt, price, range.get(0), now - 7200, closesAt,
                minutes.stream().map(m -> dayStart + m * 60).toList(), courses.getOrDefault(security.getTickerSymbol(), List.of()));
        }

        @Override
        public QuoteFeedData getHistoricalQuotes(Security security, boolean collectRawResponse) {
            requests.incrementAndGet();
            try {
                closesLoading.await();
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
            QuoteFeedData data = new QuoteFeedData();
            if (closesBroken) data.addError(new IOException("broken"));
            closes.getOrDefault(security.getTickerSymbol(), List.of())
                .forEach(p -> data.addPrice(new LatestSecurityPrice(p.getDate(), p.getValue())));
            return data;
        }
    }

    @Test
    void theDayFollowsTheLiveQuotes() throws Exception {
        Security up = held("UP", price(YESTERDAY, 100));
        held("DOWN", price(YESTERDAY, 50));
        AccountTransaction interest = new AccountTransaction(AccountTransaction.Type.INTEREST);
        interest.setDateTime(TODAY.atStartOfDay());
        interest.setCurrencyCode("EUR");
        interest.setAmount(Values.Amount.factorize(3));
        cash.addTransaction(interest);
        yahoo.prices.putAll(Map.of("UP", 104.0, "DOWN", 49.0));

        try (TestApp app = start()) {
            JsonNode first = app.get(API + "/live");
            assertEquals("refreshing", first.get("status").asText());
            assertEquals(2, first.get("nextPollSeconds").asInt());

            JsonNode live = settled(app, "");
            assertEquals("live", live.get("status").asText());
            assertEquals(300, live.get("nextPollSeconds").asInt(), 5);
            assertEquals(TODAY.toString(), live.get("day").asText());
            // 10 x 104 + 10 x 49 + 3 interest, one day before 10 x 100 + 10 x 50
            assertEquals(1533, live.get("totalValue").asDouble(), 1e-9);
            assertEquals(33, live.get("dayChange").asDouble(), 1e-9);
            assertEquals(33 / 1500.0, live.get("dayChangePct").asDouble(), 1e-8);

            JsonNode quote = of(live, "quotes", up);
            assertEquals(104, quote.get("price").asDouble(), 1e-9);
            assertEquals(0.04, quote.get("changePct").asDouble(), 1e-8);
            assertEquals(Instant.ofEpochSecond(yahoo.now).toString(), quote.get("quotedAt").asText());
            assertEquals(quote.get("quotedAt"), live.get("quotedAt"));
            assertEquals(0, live.get("gaps").size());

            assertEquals(live.get("version"), app.get(API + "/live").get("version"), "same quotes, same version");
            assertEquals(2, yahoo.requests.get());
            JsonNode tool = app.tool("folio_get_live_quotes", "{\"fileId\":\"live\"}");
            assertEquals(live.get("dayChange"), tool.get("dayChange"));
        }
    }

    /** Every report on live quotes is the report PP core gives for a file that has the same quotes stored. */
    @Test
    void reportsWithLivePricesEqualThoseOfAFileWithTheSameQuotes() throws Exception {
        Security up = held("UP", price(YESTERDAY.minusDays(1), 95), price(YESTERDAY, 100));
        Security down = held("DOWN", price(YESTERDAY, 50));
        client.addTaxonomy(TaxonomyTemplate.byId("assetclasses").build());
        Watchlist watchlist = new Watchlist();
        watchlist.setName("Mine");
        watchlist.addSecurity(up);
        client.addWatchlist(watchlist);
        yahoo.prices.putAll(Map.of("UP", 104.0, "DOWN", 49.0));
        try (TestApp app = start()) {
            JsonNode live = settled(app, "");
            String taxonomy = client.getTaxonomies().get(0).getId();
            String period = "from=" + YESTERDAY.minusDays(5) + "&to=" + TODAY;
            String day = "from=" + YESTERDAY + "&to=" + TODAY;
            up.setLatest(new LatestSecurityPrice(TODAY, Values.Quote.factorize(104)));
            down.setLatest(new LatestSecurityPrice(TODAY, Values.Quote.factorize(49)));
            new PortfolioClientAdapter().saveNew(client, dir.resolve("stored.portfolio"), false);
            assertTrue(Poll.until(() -> app.registry.count() == 2, Duration.ofSeconds(20)));

            for (String report : List.of("overview?" + period, "holdings?", "performance?" + period,
                    "performance/calculation?" + period, "performance/monthly?" + period, "performance/contributors?" + day,
                    "performance/securities?" + period, "performance/risk?" + period, "performance/wealth?" + period,
                    "instruments/" + up.getUUID() + "?" + period, "accounts?", "taxonomies?",
                    "taxonomies/" + taxonomy + "/history?" + period, "watchlists?", "trades?", "trades?groupBy=security&")) {
                JsonNode expected = app.get("/api/v1/files/stored/" + report);
                JsonNode actual = app.get(API + "/" + report + "&prices=live");
                ((ObjectNode) expected).remove("fileId");
                ((ObjectNode) actual).remove("fileId");
                assertEquals(expected, actual, report);
            }
            assertEquals(live.get("totalValue"), app.get(API + "/overview?prices=live").get("kpis").get("totalValue"));
            assertEquals(1500, app.get(API + "/overview?prices=stored").get("kpis").get("totalValue").asDouble(), 1e-9);
            JsonNode contributors = app.tool("folio_list_contributors", """
                {"fileId":"live","from":"%s","to":"%s","prices":"live"}""".formatted(YESTERDAY, TODAY));
            assertEquals(40, contributors.get("contributors").get(0).get("gain").asDouble(), 1e-9);
            app.json("GET", API + "/overview?prices=best", null, 400);
        }
    }

    @Test
    void withoutLiveQuotesTheReportsAreTheStoredOnes() throws Exception {
        held("UP", price(YESTERDAY, 100));
        yahoo.prices.put("UP", 104.0);
        try (TestApp app = start()) {
            assertEquals(app.get(API + "/overview"), app.get(API + "/overview?prices=live"));
            assertEquals(0, yahoo.requests.get(), "a report loads no quotes");
        }
    }

    @Test
    void theFileNeverNotices() throws Exception {
        Security share = held("UP", price(YESTERDAY.minusDays(1), 90));
        yahoo.prices.put("UP", 104.0);
        yahoo.closes.put("UP", List.of(price(YESTERDAY, 100)));
        try (TestApp app = start()) {
            Path file = dir.resolve("live.portfolio");
            byte[] before = Files.readAllBytes(file);
            long revision = revision(app);
            JsonNode live = settled(app, "");
            assertEquals(40, live.get("dayChange").asDouble(), 1e-9, "against the close the file lacks");
            assertArrayEquals(before, Files.readAllBytes(file));
            assertEquals(revision, revision(app));
            assertEquals(900, app.get(API + "/holdings").get("holdings").get(0).get("marketValue").asDouble(), 1e-9);

            app.json("POST", API + "/changes", """
                {"changes":[{"op":"transactions.create","input":{"transactions":[\
                {"type":"DEPOSIT","date":"%s","amount":5,"accountUuid":"%s"}]}}]}""".formatted(TODAY, cash.getUUID()), 200);
            assertEquals(revision + 1, revision(app));
            Security saved = new PortfolioClientAdapter().load(file, null).getSecurities().get(0);
            assertEquals(share.getUUID(), saved.getUUID());
            assertNull(saved.getLatest());
            assertEquals(1, saved.getPrices().size());

            int requests = yahoo.requests.get();
            JsonNode after = app.get(API + "/live");
            assertEquals("live", after.get("status").asText(), "known quotes are shown again at once");
            assertEquals(1045, after.get("totalValue").asDouble(), 1e-9);
            assertEquals(40, after.get("dayChange").asDouble(), 1e-9);
            assertTrue(after.get("version").asLong() > live.get("version").asLong());
            assertEquals(requests, yahoo.requests.get());
        }
    }

    /** Yahoo's daily prices have a gap for yesterday until late in the morning, its quote knows that close. */
    @Test
    void theQuoteFillsInTheCloseItsFeedDoesNotHaveYet() throws Exception {
        LocalDate thursday = TODAY.minusDays(4);
        // Prices at a weekend make every day a trading day, whenever this runs.
        SecurityPrice[] known = java.util.stream.IntStream.rangeClosed(4, 12).mapToObj(d -> price(TODAY.minusDays(d), 90)).toArray(SecurityPrice[]::new);
        Security share = held("UP", known);
        yahoo.prices.put("UP", 104.0);
        yahoo.closes.put("UP", List.of(price(thursday.plusDays(2), 95)));
        yahoo.previousClose = 100.0;
        try (TestApp app = start()) {
            JsonNode live = settled(app, "");
            assertEquals(40, live.get("dayChange").asDouble(), 1e-9, "against 100, not the 95 of the day before that");
            assertEquals(0.04, of(live, "quotes", share).get("changePct").asDouble(), 1e-8);
            assertEquals(100, app.get(API + "/live/securities/" + share.getUUID()).get("previousClose").asDouble(), 1e-9);
        }
    }

    /** The change of one day would otherwise be the change since the last close Folio knows. */
    @Test
    void aQuoteWithoutTheCloseBeforeItIsHeldBack() throws Exception {
        Security share = held("UP", price(TODAY.minusDays(12), 90));
        yahoo.prices.put("UP", 104.0);
        yahoo.closesBroken = true;
        try (TestApp app = start()) {
            JsonNode live = settled(app, "");
            assertEquals("closes-missing", of(live, "gaps", share).get("reason").asText());
            assertEquals(0, live.get("quotes").size());
            assertEquals(900, live.get("totalValue").asDouble(), 1e-9);
        }
    }

    /** Updating the closing prices asks for the missing day again; until then the change must not span two days. */
    @Test
    void aQuoteThatStatesTheCloseBeforeItDoesNotWaitForTheClosingPrices() throws Exception {
        held("UP", price(TODAY.minusDays(12), 90));
        yahoo.prices.put("UP", 104.0);
        yahoo.previousClose = 100.0;
        yahoo.closesLoading = new CountDownLatch(1);
        try (TestApp app = start()) {
            JsonNode[] live = new JsonNode[1];
            assertTrue(Poll.until(() -> {
                try {
                    live[0] = app.get(API + "/live");
                } catch (Exception e) {
                    throw new AssertionError(e);
                }
                return live[0].get("quotes").size() == 1;
            }, Duration.ofSeconds(20)));
            assertEquals("refreshing", live[0].get("status").asText());
            assertEquals(0.04, live[0].get("quotes").get(0).get("changePct").asDouble(), 1e-8);
        } finally {
            yahoo.closesLoading.countDown();
        }
    }

    @Test
    void aQuoteThatStatesTheCloseBeforeItNeedsNoOtherSource() throws Exception {
        held("UP", price(TODAY.minusDays(12), 90));
        yahoo.prices.put("UP", 104.0);
        yahoo.previousClose = 100.0;
        yahoo.closesBroken = true;
        try (TestApp app = start()) {
            JsonNode live = settled(app, "");
            assertEquals(0, live.get("gaps").size());
            assertEquals(1040, live.get("totalValue").asDouble(), 1e-9);
            assertEquals(100, app.get(API + "/live/securities/" + live.get("quotes").get(0).get("securityUuid").asText())
                .get("previousClose").asDouble(), 1e-9);
        }
    }

    @Test
    void namesWhatHasNoLiveQuote() throws Exception {
        Security gone = held("GONE", price(YESTERDAY, 100));
        Security manual = held("MANUAL", price(YESTERDAY, 50));
        manual.setFeed(QuoteFeed.MANUAL);
        try (TestApp app = start()) {
            JsonNode live = settled(app, "");
            assertEquals("unavailable", live.get("status").asText());
            assertEquals("no-quote", of(live, "gaps", gone).get("reason").asText());
            assertEquals("manual", of(live, "gaps", manual).get("reason").asText());
            assertEquals(1500, live.get("totalValue").asDouble(), 1e-9);
            assertEquals(YESTERDAY.toString(), live.get("day").asText());
            assertTrue(live.get("quotedAt").isNull());
            assertEquals(0, live.get("version").asLong());
        }
    }

    @Test
    void securitiesNotHeldAreLoadedOnRequestOnly() throws Exception {
        held("UP", price(YESTERDAY, 100));
        Security watched = security("WATCHED", price(YESTERDAY, 10));
        client.addSecurity(watched);
        yahoo.prices.putAll(Map.of("UP", 104.0, "WATCHED", 11.0));
        try (TestApp app = start()) {
            assertEquals(1, settled(app, "").get("quotes").size());
            JsonNode live = settled(app, "?securities=" + watched.getUUID() + ",not-in-the-file");
            assertEquals(11, of(live, "quotes", watched).get("price").asDouble(), 1e-9);
            assertEquals(40, live.get("dayChange").asDouble(), 1e-9);
            assertEquals(60, settled(app, "?focus=" + watched.getUUID()).get("nextPollSeconds").asInt(), 5);
        }
    }

    @Test
    void afterTheCloseTheDayStaysAndNothingIsAsked() throws Exception {
        held("UP", price(YESTERDAY, 100));
        yahoo.prices.put("UP", 104.0);
        yahoo.closesAt = yahoo.now - 3600;
        try (TestApp app = start()) {
            JsonNode live = settled(app, "");
            assertEquals("closed", live.get("status").asText());
            assertEquals(40, live.get("dayChange").asDouble(), 1e-9);
            assertEquals(1800, live.get("nextPollSeconds").asInt());
        }
    }

    @Test
    void yesterdaysQuoteIsNotLive() throws Exception {
        held("UP", price(YESTERDAY.minusDays(1), 100), price(YESTERDAY, 103));
        yahoo.prices.put("UP", 104.0);
        yahoo.quotedAt = YESTERDAY.atTime(12, 0).atZone(ZoneId.systemDefault()).toEpochSecond();
        try (TestApp app = start()) {
            JsonNode live = settled(app, "");
            assertEquals("closed", live.get("status").asText());
            assertEquals(YESTERDAY.toString(), live.get("day").asText());
        }
    }

    @Test
    void theCourseOfTheDayEndsAtTheValueOfNow() throws Exception {
        Security up = held("UP", price(YESTERDAY, 100));
        Security late = held("LATE", price(YESTERDAY, 50));
        Security plain = held("PLAIN", price(YESTERDAY, 20));
        yahoo.prices.putAll(Map.of("UP", 104.0, "LATE", 49.0, "PLAIN", 21.0));
        yahoo.courses.put("UP", java.util.Arrays.asList(101.0, 102.0, 103.0, null, 99.0, 104.0));
        yahoo.ranges.put("LATE", List.of(48.5, 47.0));
        yahoo.courses.put("LATE", java.util.Arrays.asList(null, null, null, null, 48.0, 49.0));

        try (TestApp app = start()) {
            assertEquals(0, app.get(API + "/live/day").get("points").size(), "nothing is loaded by asking for the course");
            JsonNode live = settled(app, "");
            assertTrue(live.get("hasCurve").asBoolean());
            JsonNode day = app.get(API + "/live/day");
            assertEquals(live.get("version"), day.get("version"));
            assertEquals(1700, day.get("previousValue").asDouble(), 1e-9);
            // PLAIN has no course: 21 all day. LATE counts with yesterday's 50 until its first trade.
            List<Double> values = new java.util.ArrayList<>();
            day.get("points").forEach(p -> values.add(p.get("value").asDouble()));
            assertEquals(List.of(1720.0, 1740.0, 1680.0, 1680.0, 1680.0, 1740.0), values);
            JsonNode last = day.get("points").get(5);
            assertEquals(live.get("totalValue"), last.get("value"));
            assertEquals(live.get("dayChange"), last.get("change"));
            assertEquals(live.get("dayChangePct"), last.get("changePct"));
            assertEquals(1, day.get("withoutCurve").size());
            assertEquals(plain.getUUID(), day.get("withoutCurve").get(0).get("securityUuid").asText());
            assertEquals(live, app.get(API + "/live"), "earlier prices are gone again");

            JsonNode security = app.get(API + "/live/securities/" + up.getUUID());
            assertEquals(5, security.get("bars").size(), "a minute without a trade is left out");
            assertEquals(101, security.get("bars").get(0).get("price").asDouble(), 1e-9);
            assertEquals(100, security.get("previousClose").asDouble(), 1e-9);
            assertEquals(104, security.get("high").asDouble(), 1e-9);
            assertEquals(99, security.get("low").asDouble(), 1e-9, "none stated, so that of the course");
            assertEquals(of(live, "quotes", up), security.get("quote"));
            JsonNode stale = app.get(API + "/live/securities/" + late.getUUID());
            assertEquals(49, stale.get("high").asDouble(), 1e-9, "never below the course and the price");
            assertEquals(47, stale.get("low").asDouble(), 1e-9, "a stated price beyond the course counts");
            assertTrue(app.get(API + "/live/securities/" + plain.getUUID()).get("low").isNull());
            assertEquals(false, app.get(API + "/live/securities/" + plain.getUUID()).get("quote").get("hasCurve").asBoolean());
            assertEquals("instrument-not-found",
                app.json("GET", API + "/live/securities/nope", null, 404).get("code").asText());
            assertTrue(late.getLatest() == null);
        }
    }

    @Test
    void turnedOffNothingIsAskedAndTheClosesCount() throws Exception {
        held("UP", price(YESTERDAY, 100));
        yahoo.prices.put("UP", 104.0);
        try (TestApp app = start()) {
            assertTrue(app.get("/api/v1/live-settings").get("enabled").asBoolean(), "on by default");
            JsonNode on = settled(app, "");
            app.json("PUT", "/api/v1/live-settings", "{}", 422);
            app.json("PUT", "/api/v1/live-settings", "{\"enabled\":false}", 200);
            int requests = yahoo.requests.get();

            JsonNode off = app.get(API + "/live");
            assertEquals("off", off.get("status").asText());
            assertEquals(0, off.get("version").asLong());
            assertEquals(0, off.get("quotes").size() + off.get("gaps").size());
            assertEquals(1000, off.get("totalValue").asDouble(), 1e-9);
            assertEquals(app.get(API + "/overview"), app.get(API + "/overview?prices=live"));
            assertEquals(requests, yahoo.requests.get());

            app.json("PUT", "/api/v1/live-settings", "{\"enabled\":true}", 200);
            assertEquals(on.get("version"), app.get(API + "/live").get("version"));
        }
        try (TestApp app = TestApp.start(dir, true)) {
            app.json("PUT", "/api/v1/live-settings", "{\"enabled\":false}", 403);
        }
        Path settings = dir.resolve("live-quotes/settings.json");
        Files.writeString(settings, "{");
        try (TestApp app = TestApp.start(dir, true)) {
            assertEquals(false, app.get("/api/v1/live-settings").get("enabled").asBoolean(), "never on by accident");
        }
    }

    @Test
    void theYahooOfferSwitchesOnlyTheLatestQuoteOfSecuritiesYahooKnows() throws Exception {
        Security known = atPp("KNOWN.DE", "EUR");
        Security other = atPp("OTHER.DE", "EUR");
        Security dollars = atPp("DOLLARS.DE", "USD");
        Security unknown = atPp("UNKNOWN.TG", "EUR");
        Security noTicker = atPp(null, "EUR");
        Security live = held("LIVE", price(YESTERDAY, 100));
        yahoo.prices.putAll(Map.of("KNOWN.DE", 101.0, "OTHER.DE", 7.0, "DOLLARS.DE", 101.0, "LIVE", 100.0));

        try (TestApp app = start()) {
            JsonNode offer = app.get(API + "/live/yahoo-offer");
            assertEquals(false, offer.get("answered").asBoolean());
            assertEquals(4, offer.get("securities").size());
            assertEquals("end-of-day-only", of(offer, "securities", known).get("reason").asText());
            assertEquals("Portfolio Performance (built-in)", of(offer, "securities", known).get("source").asText());
            settled(app, "");
            assertEquals(List.of("LIVE"), List.copyOf(yahoo.asked), "no ticker goes to Yahoo before the user agrees");

            JsonNode answer = answer(app, List.of(known, other, dollars, unknown, noTicker, live));
            assertEquals(1, answer.get("switched").size());
            assertEquals(known.getUUID(), answer.get("switched").get(0).asText());
            assertEquals("price-differs", of(answer, "refused", other).get("reason").asText());
            assertEquals("other-currency", of(answer, "refused", dollars).get("reason").asText());
            assertEquals("no-quote", of(answer, "refused", unknown).get("reason").asText());
            assertEquals(3, answer.get("refused").size());

            assertEquals(101, of(settled(app, ""), "quotes", known).get("price").asDouble(), 1e-9);
            offer = app.get(API + "/live/yahoo-offer");
            assertEquals(true, offer.get("answered").asBoolean());
            assertEquals(3, offer.get("securities").size(), "still to be had in the settings");
        }
        Client saved = new PortfolioClientAdapter().load(dir.resolve("live.portfolio"), null);
        for (Security s : saved.getSecurities()) {
            assertEquals(s.getUUID().equals(live.getUUID()) ? "YAHOO" : "PP", s.getFeed(), "closing prices keep their source");
            assertEquals(s.getUUID().equals(known.getUUID()) ? "YAHOO" : null, s.getLatestFeed());
        }
    }

    @Test
    void theYahooOfferIsMadeOnce() throws Exception {
        Security known = atPp("KNOWN.DE", "EUR");
        yahoo.prices.put("KNOWN.DE", 101.0);
        yahoo.limited = true;
        try (TestApp app = start()) {
            long revision = revision(app);
            app.json("POST", API + "/live/yahoo-offer", "{}", 422);
            assertEquals("rate-limited", of(answer(app, List.of(known)), "refused", known).get("reason").asText());
            assertEquals(false, app.get(API + "/live/yahoo-offer").get("answered").asBoolean(), "Yahoo gave no answer");

            assertEquals(0, answer(app, List.of()).get("switched").size());
            assertEquals(true, app.get(API + "/live/yahoo-offer").get("answered").asBoolean());
            assertEquals(revision, revision(app), "declining changes nothing");

            app.json("PUT", "/api/v1/live-settings", "{\"enabled\":false}", 200);
            assertEquals(0, app.get(API + "/live/yahoo-offer").get("securities").size());
        }
        try (TestApp app = TestApp.start(dir, true)) {
            app.json("POST", API + "/live/yahoo-offer", "{\"securityUuids\":[]}", 403);
        }
    }

    @Test
    void anUnknownFileIsNotFound() throws Exception {
        held("UP", price(YESTERDAY, 100));
        try (TestApp app = start()) {
            assertEquals("file-not-found", app.json("GET", "/api/v1/files/nope/live", null, 404).get("code").asText());
        }
    }

    // ---- helpers --------------------------------------------------------------------------------

    private static JsonNode settled(TestApp app, String query) throws Exception {
        JsonNode[] last = new JsonNode[1];
        assertTrue(Poll.until(() -> {
            try {
                last[0] = app.get(API + "/live" + query);
            } catch (Exception e) {
                throw new AssertionError(e);
            }
            return !"refreshing".equals(last[0].get("status").asText());
        }, Duration.ofSeconds(60)), () -> String.valueOf(last[0]));
        return last[0];
    }

    private static JsonNode of(JsonNode report, String list, Security security) {
        return StreamSupport.stream(report.get(list).spliterator(), false)
            .filter(n -> n.get("securityUuid").asText().equals(security.getUUID())).findFirst()
            .orElseThrow(() -> new AssertionError(security.getName() + " is not in " + report));
    }

    /** Closing prices from PP's quote service, which has no live quotes for European exchanges. */
    private Security atPp(String ticker, String currency) {
        Security s = held(ticker == null ? "none" : ticker, price(YESTERDAY, 100));
        s.setTickerSymbol(ticker);
        s.setCurrencyCode(currency);
        s.setFeed("PP");
        return s;
    }

    private static JsonNode answer(TestApp app, List<Security> chosen) throws Exception {
        String uuids = chosen.stream().map(s -> "\"" + s.getUUID() + "\"").collect(Collectors.joining(","));
        return app.json("POST", API + "/live/yahoo-offer", "{\"securityUuids\":[" + uuids + "]}", 200);
    }

    private static long revision(TestApp app) throws Exception {
        return app.get("/api/v1/files").get("files").get(0).get("revision").asLong();
    }

    private static SecurityPrice price(LocalDate date, double value) {
        return new SecurityPrice(date, Values.Quote.factorize(value));
    }

    private static Security security(String ticker, SecurityPrice... prices) {
        Security s = new Security(ticker, "EUR");
        s.setTickerSymbol(ticker);
        s.setFeed(YahooFinanceQuoteFeed.ID);
        for (SecurityPrice p : prices) s.addPrice(p);
        return s;
    }

    /** Ten shares. */
    private Security held(String ticker, SecurityPrice... prices) {
        Security s = security(ticker, prices);
        client.addSecurity(s);
        depot.addTransaction(new PortfolioTransaction(TODAY.minusDays(20).atStartOfDay(), "EUR",
            Values.Amount.factorize(1000), s, Values.Share.factorize(10),
            PortfolioTransaction.Type.DELIVERY_INBOUND, 0, 0));
        return s;
    }

    private TestApp start() throws Exception {
        client.setBaseCurrency("EUR");
        cash.setCurrencyCode("EUR");
        client.addAccount(cash);
        depot.setReferenceAccount(cash);
        client.addPortfolio(depot);
        Path file = dir.resolve("live.portfolio");
        new PortfolioClientAdapter().saveNew(client, file, false);
        return TestApp.startWithLive(dir, id -> switch (id) {
            case QuoteFeed.MANUAL -> null;
            case "PP" -> Factory.getQuoteFeedProvider(id);
            default -> yahoo;
        });
    }
}
