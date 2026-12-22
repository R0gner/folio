package dev.folio.core.live;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import dev.folio.core.QuoteSourceCatalog;
import java.io.IOException;
import java.io.InputStream;
import java.lang.reflect.Field;
import java.lang.reflect.Modifier;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Set;
import name.abuchen.portfolio.model.LatestSecurityPrice;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.model.SecurityPrice;
import name.abuchen.portfolio.money.Values;
import name.abuchen.portfolio.online.Factory;
import name.abuchen.portfolio.online.QuoteFeed;
import name.abuchen.portfolio.online.impl.AlphavantageQuoteFeed;
import name.abuchen.portfolio.online.impl.GenericJSONQuoteFeed;
import name.abuchen.portfolio.online.impl.KrakenQuoteFeed;
import name.abuchen.portfolio.online.impl.PortfolioPerformanceFeed;
import name.abuchen.portfolio.online.impl.YahooFinanceQuoteFeed;
import name.abuchen.portfolio.util.WebAccess.WebAccessException;
import org.junit.jupiter.api.Test;

/** Which securities can have a live quote, and what Folio reads from an answer. The answers follow Yahoo's format. */
class LiveQuoteSourceTest {

    private static final LocalDate FRIDAY = LocalDate.of(2024, 6, 14);

    // ---- Yahoo ----------------------------------------------------------------------------------

    @Test
    void readsPriceTimeAndTradingHours() throws Exception {
        Quote quote = yahoo("sap", "EUR");
        assertEquals(Values.Quote.factorize(177.24), quote.price().getValue());
        assertEquals(FRIDAY, quote.price().getDate());
        assertEquals(Instant.parse("2024-06-14T09:15:00Z"), quote.quotedAt());
        assertEquals(Instant.parse("2024-06-14T07:00:00Z"), quote.opensAt());
        assertEquals(Instant.parse("2024-06-14T15:30:00Z"), quote.closesAt());
        assertEquals(Values.Quote.factorize(175.5), quote.previousClose());
        assertFalse(quote.closedAt(Instant.parse("2024-06-14T09:20:00Z")));
        assertTrue(quote.closedAt(Instant.parse("2024-06-14T18:00:00Z")));
    }

    /** 22:00 in Berlin is still Friday in New York, and the date is the exchange's. */
    @Test
    void theDateIsTheOneAtTheExchange() throws Exception {
        assertEquals(FRIDAY, yahoo("apple", "USD").price().getDate());
        assertEquals(FRIDAY.plusDays(1), yahoo("bitcoin", "EUR").price().getDate());
    }

    @Test
    void penceBecomePoundsOnlyForASecurityInPounds() throws Exception {
        assertEquals(Values.Quote.factorize(0.695), yahoo("vodafone-pence", "GBP").price().getValue());
        assertEquals(Values.Quote.factorize(69.5), yahoo("vodafone-pence", "GBX").price().getValue());
    }

    @Test
    void theMinutesOfTheDayAreInTheUnitOfThePrice() throws Exception {
        assertEquals(List.of(68.9, 69.02, 69.26, 69.38, 69.5), minutes(yahoo("vodafone-pence", "GBX")));
        assertEquals(List.of(0.689, 0.6902, 0.6926, 0.6938, 0.695), minutes(yahoo("vodafone-pence", "GBP")));
        assertEquals(List.of(214.24, 213.89, 213.19, 212.84, 212.49), minutes(yahoo("apple", "USD")), "without the noise of 32-bit numbers");
    }

    @Test
    void aFundWithOnePriceADayHasNoCourse() throws Exception {
        Quote fund = yahoo("fund", "USD");
        assertEquals(Values.Quote.factorize(677.88), fund.price().getValue());
        assertEquals(Values.Quote.factorize(675.46), fund.previousClose());
        assertEquals(List.of(), fund.bars());
    }

    /** Between the opening and the first trade Yahoo has Friday's price, no course and, as close before, Friday's too. */
    @Test
    void theCourseAndTheCloseBeforeItStayUntilTheFirstTradeOfTheNextDay() throws Exception {
        Quote friday = yahoo("sap", "EUR");
        Quote opened = yahoo("sap-opened", "EUR");
        assertEquals(friday.price().getDate(), opened.price().getDate());
        assertNull(opened.previousClose());
        assertEquals(friday.bars(), opened.completedBy(friday).bars());
        assertEquals(friday.previousClose(), opened.completedBy(friday).previousClose());
        Quote monday = new Quote("YAHOO", new LatestSecurityPrice(FRIDAY.plusDays(3), 100), "EUR", null, null, null, null, List.of());
        assertEquals(monday, monday.completedBy(friday));
    }

    private static List<Double> minutes(Quote quote) {
        return quote.bars().stream().map(b -> b.price() / Values.Quote.divider()).toList();
    }

    @Test
    void anAnswerWithoutAPriceIsNoQuote() throws Exception {
        assertNull(yahoo("empty", "EUR"));
    }

    @Test
    void thePreviousCloseIsInTheUnitOfThePrice() throws Exception {
        assertEquals(Values.Quote.factorize(68.9), yahoo("vodafone-pence", "GBX").previousClose());
        assertEquals(Values.Quote.factorize(0.689), yahoo("vodafone-pence", "GBP").previousClose());
    }

    /** PP's own method logs this error and answers "no quote"; Folio has to see it to pause. */
    @Test
    void tooManyRequestsStayVisible() {
        YahooFinanceQuoteFeed refusing = new YahooFinanceQuoteFeed() {
            @Override
            public String rpcLatestQuote(Security security) throws IOException {
                throw new WebAccessException("Too Many Requests", 429, List.of(), "");
            }
        };
        Exception failure = assertThrows(WebAccessException.class,
            () -> source(refusing).quoteOf(security("SAP.DE", YahooFinanceQuoteFeed.ID)).request().call().call());
        assertEquals(GapReason.RATE_LIMITED, LiveQuoteSource.reason(failure));
    }

    // ---- which source is live -------------------------------------------------------------------

    @Test
    void saysWhyThereIsNoLiveQuote() {
        assertEquals(GapReason.MANUAL, gap(security("X", QuoteFeed.MANUAL)));
        assertEquals(GapReason.MANUAL, gap(security("X", null)));
        assertEquals(GapReason.END_OF_DAY_ONLY, gap(security("DE", "EUROSTATHICP")));
        assertEquals(GapReason.END_OF_DAY_ONLY, gap(security("MBG.DE", QuoteSourceCatalog.PP)));
        assertEquals(GapReason.NEEDS_LOGIN, gap(security("MSFT", QuoteSourceCatalog.PP)));
        assertEquals(GapReason.NEEDS_LOGIN, gap(security("ACME.DE", QuoteSourceCatalog.PP)), "its closing prices need it, too");
        assertEquals(GapReason.NEEDS_KEY, gap(security("MSFT", AlphavantageQuoteFeed.ID)));
        assertNull(gap(security("SAP.DE", YahooFinanceQuoteFeed.ID)));
        assertNull(gap(security("XBTEUR", KrakenQuoteFeed.ID)));
    }

    @Test
    void theFeedForTheLatestQuoteDecides() {
        Security security = security("SAP.DE", YahooFinanceQuoteFeed.ID);
        security.setLatestFeed(QuoteFeed.MANUAL);
        assertEquals(GapReason.MANUAL, gap(security));
        security = security("SAP.DE", QuoteFeed.MANUAL);
        security.setLatestFeed(YahooFinanceQuoteFeed.ID);
        assertNull(gap(security));
    }

    @Test
    void aPageForClosingPricesIsNotLive() {
        Security security = security("X", GenericJSONQuoteFeed.ID);
        security.setFeedURL("https://example.org/prices.json");
        assertEquals(GapReason.END_OF_DAY_ONLY, gap(security));
        security.setLatestFeed(GenericJSONQuoteFeed.ID);
        security.setLatestFeedURL("https://example.org/latest.json");
        assertNull(gap(security));
    }

    @Test
    void aPlanWithoutLatestQuotesIsNamed() {
        LiveQuoteSource source = new LiveQuoteSource(Factory::getQuoteFeedProvider, id -> true, () -> "free", Clock.systemUTC());
        FeedRequest<Quote> request = source.quoteOf(security("MSFT", QuoteSourceCatalog.PP)).request();
        assertEquals(GapReason.NEEDS_PLAN, LiveQuoteSource.reason(assertThrows(Exception.class, () -> request.call().call())));
    }

    /** PP keeps this list private; Folio needs it to say "closing prices only" instead of "no quote". */
    @Test
    void knowsTheExchangesWithoutLatestQuoteInPpsFeed() throws Exception {
        for (Field field : PortfolioPerformanceFeed.class.getDeclaredFields()) {
            if (!Modifier.isStatic(field.getModifiers()) || !Set.class.isAssignableFrom(field.getType())) continue;
            field.setAccessible(true);
            if (QuoteSourceCatalog.PP_WITHOUT_LATEST.equals(field.get(null))) return;
        }
        throw new AssertionError("PP's list of exchanges changed; update QuoteSourceCatalog.PP_WITHOUT_LATEST");
    }

    /** One request for two securities with the same source, another one as soon as the answer could differ. */
    @Test
    void theKeyHoldsWhatTheAnswerDependsOn() {
        String key = key(security("SAP.DE", YahooFinanceQuoteFeed.ID));
        assertEquals(key, key(security("SAP.DE", YahooFinanceQuoteFeed.ID)));
        assertNotEquals(key, key(security("SAP.F", YahooFinanceQuoteFeed.ID)));
        Security dollars = security("SAP.DE", YahooFinanceQuoteFeed.ID);
        dollars.setCurrencyCode("USD");
        assertNotEquals(key, key(dollars));
    }

    // ---- closing prices before the quote --------------------------------------------------------

    @Test
    void theCloseOfTheTradingDayBeforeIsNeeded() {
        Security share = security("X", YahooFinanceQuoteFeed.ID);
        assertTrue(LiveQuoteSource.lacksCloseBefore(share, FRIDAY));
        share.addPrice(new SecurityPrice(FRIDAY.minusDays(2), 100));
        assertTrue(LiveQuoteSource.lacksCloseBefore(share, FRIDAY));
        share.addPrice(new SecurityPrice(FRIDAY.minusDays(1), 100));
        assertFalse(LiveQuoteSource.lacksCloseBefore(share, FRIDAY));
        share.addPrice(new SecurityPrice(FRIDAY, 100));
        assertFalse(LiveQuoteSource.lacksCloseBefore(share, FRIDAY.plusDays(3)), "Friday is the day before Monday");
        share.addPrice(new SecurityPrice(FRIDAY.plusDays(1), 100));
        assertTrue(LiveQuoteSource.lacksCloseBefore(share, FRIDAY.plusDays(3)), "a coin has a price on Sunday");
    }

    @Test
    void theStatedPreviousCloseFillsOnlyAMissingDay() {
        Security share = security("X", YahooFinanceQuoteFeed.ID);
        share.addPrice(new SecurityPrice(FRIDAY.minusDays(1), 100));
        LocalDate monday = FRIDAY.plusDays(3);
        Quote quote = new Quote("YAHOO", new LatestSecurityPrice(monday, 120), null, null, 110L, null, null, List.of());
        assertEquals(List.of(new SecurityPrice(FRIDAY, 110)), LiveQuoteSource.withCloseBefore(share, quote, List.of()));
        List<SecurityPrice> loaded = List.of(new SecurityPrice(FRIDAY, 111));
        assertEquals(loaded, LiveQuoteSource.withCloseBefore(share, quote, loaded), "the close of the feed counts");
        Quote afterHoliday = new Quote("YAHOO", new LatestSecurityPrice(monday, 120), null, null, 100L, null, null, List.of());
        assertEquals(List.of(), LiveQuoteSource.withCloseBefore(share, afterHoliday, List.of()));
    }

    // ---- helpers --------------------------------------------------------------------------------

    private static Quote yahoo(String answer, String currency) throws Exception {
        String json;
        try (InputStream in = LiveQuoteSourceTest.class.getResourceAsStream("/live/yahoo-" + answer + ".json")) {
            json = new String(assertNotNullAnd(in).readAllBytes(), StandardCharsets.UTF_8);
        }
        YahooFinanceQuoteFeed feed = new YahooFinanceQuoteFeed() {
            @Override
            public String rpcLatestQuote(Security security) {
                return json;
            }
        };
        Security security = security("X", YahooFinanceQuoteFeed.ID);
        security.setCurrencyCode(currency);
        return source(feed).quoteOf(security).request().call().call();
    }

    private static InputStream assertNotNullAnd(InputStream in) {
        assertNotNull(in);
        return in;
    }

    private static LiveQuoteSource source(QuoteFeed feed) {
        return new LiveQuoteSource(id -> feed, id -> true, () -> null, Clock.systemUTC());
    }

    /** With PP's own feeds and no credentials; nothing is sent, only the lookup is asked. */
    private static LiveQuoteSource.Lookup<Quote> lookup(Security security) {
        return new LiveQuoteSource(Factory::getQuoteFeedProvider,
            id -> QuoteSourceCatalog.forFeed(id).map(s -> !s.required()).orElse(true), () -> null, Clock.systemUTC())
            .quoteOf(security);
    }

    private static GapReason gap(Security security) {
        return lookup(security).gap();
    }

    private static String key(Security security) {
        return lookup(security).request().key();
    }

    private static Security security(String ticker, String feed) {
        Security security = new Security(ticker, "EUR");
        security.setTickerSymbol(ticker);
        security.setFeed(feed);
        return security;
    }
}
