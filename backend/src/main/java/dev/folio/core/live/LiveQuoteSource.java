package dev.folio.core.live;

import dev.folio.core.QuoteDownload;
import dev.folio.core.QuoteSourceCatalog;
import dev.folio.core.model.Nullable;
import java.time.Clock;
import java.time.DayOfWeek;
import java.time.Duration;
import java.time.LocalDate;
import java.util.Comparator;
import java.util.List;
import java.util.Set;
import java.util.function.Function;
import java.util.function.Predicate;
import java.util.function.Supplier;
import java.util.stream.Collectors;
import java.util.stream.Stream;
import name.abuchen.portfolio.model.LatestSecurityPrice;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.model.SecurityPrice;
import name.abuchen.portfolio.online.AuthenticationExpiredException;
import name.abuchen.portfolio.online.FeedConfigurationException;
import name.abuchen.portfolio.online.QuoteFeed;
import name.abuchen.portfolio.online.QuoteFeedData;
import name.abuchen.portfolio.online.impl.AlphavantageQuoteFeed;
import name.abuchen.portfolio.online.impl.BinanceFuturesUsdsMarginedQuoteFeed;
import name.abuchen.portfolio.online.impl.BinanceQuoteFeed;
import name.abuchen.portfolio.online.impl.BitfinexQuoteFeed;
import name.abuchen.portfolio.online.impl.CoinGeckoQuoteFeed;
import name.abuchen.portfolio.online.impl.GenericJSONQuoteFeed;
import name.abuchen.portfolio.online.impl.HTMLTableQuoteFeed;
import name.abuchen.portfolio.online.impl.KrakenQuoteFeed;
import name.abuchen.portfolio.online.impl.MEXCQuoteFeed;
import name.abuchen.portfolio.online.impl.TwelveDataQuoteFeed;
import name.abuchen.portfolio.online.impl.YahooFinanceQuoteFeed;
import name.abuchen.portfolio.util.WebAccess.WebAccessException;

/**
 * Where a security's live quote comes from: the feed PP asks for the latest quote, if that feed can answer during the
 * day. Folio never picks a source the user did not set.
 */
public final class LiveQuoteSource {

    /** The request to send, or the reason why there is none. */
    public record Lookup<T>(@Nullable FeedRequest<T> request, @Nullable GapReason gap) {

        static <T> Lookup<T> none(GapReason gap) {
            return new Lookup<>(null, gap);
        }
    }

    private static final class PlanWithoutLatestException extends Exception {
        private static final long serialVersionUID = 1L;

        PlanWithoutLatestException() {
            super("The plan of the signed-in PP account has no latest quotes");
        }
    }

    /** Traded around the clock: what these return is the price of the moment they are asked. */
    private static final Set<String> ALWAYS_OPEN = Set.of(KrakenQuoteFeed.ID, BinanceQuoteFeed.ID,
        BinanceFuturesUsdsMarginedQuoteFeed.ID, BitfinexQuoteFeed.ID, MEXCQuoteFeed.ID, CoinGeckoQuoteFeed.ID);
    /** A page set up for the closing prices is a price history; only one entered for the latest quote is live. */
    private static final Set<String> PAGES = Set.of(GenericJSONQuoteFeed.ID, HTMLTableQuoteFeed.ID);

    private static final String PP_PLAN_WITH_LATEST = "premium";

    /** These count requests per day, so they are asked no more often than by PP desktop. */
    private static final Set<String> DAILY_QUOTA = Set.of(AlphavantageQuoteFeed.ID, TwelveDataQuoteFeed.ID);
    private static final Duration PP_DESKTOP_PACE = Duration.ofMinutes(30);
    /** Often enough for a close that arrives late, seldom enough for a day after a holiday. */
    private static final Duration CLOSES_PACE = Duration.ofHours(4);

    private final Function<String, QuoteFeed> feeds;
    private final Predicate<String> feedReady;
    private final Supplier<String> ppPlan;
    private final Clock clock;

    /**
     * @param feeds     PP's feed by id; replaceable, so tests need no network
     * @param feedReady false for a feed whose credentials are missing
     * @param ppPlan    plan of the signed-in PP account, null when unknown; only called while a quote is loaded
     */
    public LiveQuoteSource(Function<String, QuoteFeed> feeds, Predicate<String> feedReady, Supplier<String> ppPlan,
                           Clock clock) {
        this.feeds = feeds;
        this.feedReady = feedReady;
        this.ppPlan = ppPlan;
        this.clock = clock;
    }

    /** {@code security} is a copy nobody changes any more: the request reads it later, on another thread. */
    public Lookup<Quote> quoteOf(Security security) {
        String feedId = QuoteDownload.latestFeed(security);
        QuoteFeed feed = feed(security, feedId);
        if (feed == null) return Lookup.none(GapReason.MANUAL);
        String ticker = QuoteDownload.latestTicker(security);
        // Before the kind of source: without credentials not even its closing prices arrive.
        GapReason credentials = missingCredentials(feedId, ticker);
        if (credentials != null) return Lookup.none(credentials);
        if (!isLive(feed, security, ticker)) return Lookup.none(GapReason.END_OF_DAY_ONLY);
        return new Lookup<>(new FeedRequest<>(key("latest", security, feedId, ticker, security.getLatestFeedURL()),
            feed.getLatestGroupingCriterion(security), DAILY_QUOTA.contains(feedId) ? PP_DESKTOP_PACE : Duration.ZERO,
            () -> {
                // Here and not above: the plan may have to be asked for first.
                if (needsBetterPlan(feedId, ticker)) throw new PlanWithoutLatestException();
                return fetch(feed, QuoteDownload.copyForLatest(security));
            }), null);
    }

    /**
     * The closing prices since the last stored one; {@code security} as for {@link #quoteOf}. Without a feed for them
     * ({@code request} and {@code gap} null) there is nothing to wait for: the user keeps them up to date.
     */
    public Lookup<List<SecurityPrice>> closesOf(Security security) {
        String feedId = security.getFeed();
        QuoteFeed feed = feed(security, feedId);
        if (feed == null) return new Lookup<>(null, null);
        GapReason credentials = missingCredentials(feedId, security.getTickerSymbol());
        if (credentials != null) return Lookup.none(credentials);
        List<SecurityPrice> prices = security.getPrices();
        String last = prices.isEmpty() ? "" : prices.get(prices.size() - 1).getDate().toString();
        return new Lookup<>(new FeedRequest<>(
            key("closes " + last, security, feedId, security.getTickerSymbol(), security.getFeedURL()),
            feed.getGroupingCriterion(security), CLOSES_PACE, () -> closes(feed, security.deepCopy())), null);
    }

    /** What a failed request means for the user. */
    public static GapReason reason(Throwable failure) {
        if (QuoteSourceCatalog.isRateLimit(failure)) return GapReason.RATE_LIMITED;
        if (failure instanceof PlanWithoutLatestException) return GapReason.NEEDS_PLAN;
        if (failure instanceof AuthenticationExpiredException) return GapReason.NEEDS_LOGIN;
        return failure instanceof FeedConfigurationException
            || (failure instanceof WebAccessException w && w.getHttpErrorCode() == 404) ? GapReason.NO_QUOTE : GapReason.ERROR;
    }

    private @Nullable QuoteFeed feed(Security security, @Nullable String feedId) {
        return feedId == null || QuoteFeed.MANUAL.equals(feedId) || security.isRetired() ? null : feeds.apply(feedId);
    }

    private static boolean isLive(QuoteFeed feed, Security security, @Nullable String ticker) {
        String id = feed.getId();
        if (PAGES.contains(id)) return id.equals(security.getLatestFeed());
        return QuoteSourceCatalog.isLive(id, ticker);
    }

    private @Nullable GapReason missingCredentials(String feedId, @Nullable String ticker) {
        if (feedReady.test(feedId)) return null;
        if (!QuoteSourceCatalog.PP.equals(feedId)) return GapReason.NEEDS_KEY;
        return QuoteSourceCatalog.ppNeedsLogin(ticker) ? GapReason.NEEDS_LOGIN : null;
    }

    private boolean needsBetterPlan(String feedId, @Nullable String ticker) {
        if (!QuoteSourceCatalog.PP.equals(feedId) || !QuoteSourceCatalog.ppNeedsLogin(ticker)) return false;
        String plan = ppPlan.get();
        return plan != null && !PP_PLAN_WITH_LATEST.equals(plan);
    }

    /** Everything the answer depends on. */
    private static String key(String kind, Security security, String feedId, @Nullable String ticker, @Nullable String url) {
        return List.of(kind, feedId, String.valueOf(ticker), String.valueOf(url), String.valueOf(security.getCurrencyCode()),
            security.getProperties().map(p -> p.getType() + "=" + p.getName() + "=" + p.getValue()).sorted()
                .collect(Collectors.joining(","))).toString();
    }

    private @Nullable Quote fetch(QuoteFeed feed, Security asked) throws Exception {
        if (feed instanceof YahooFinanceQuoteFeed yahoo) return YahooLive.fetch(yahoo, asked);
        LatestSecurityPrice price = feed.getLatestQuote(asked).orElse(null);
        if (price == null || price.getValue() <= 0) return null;
        if (TwelveDataQuoteFeed.ID.equals(feed.getId())) price = datedToTradingDay(asked, price);
        return new Quote(feed.getId(), price, null, ALWAYS_OPEN.contains(feed.getId()) ? clock.instant() : null, null, null, null, List.of());
    }

    /** Twelve Data dates every price today; at the weekend that is Friday's. */
    private static LatestSecurityPrice datedToTradingDay(Security security, LatestSecurityPrice price) {
        LocalDate day = tradesOnWeekends(security) ? price.getDate() : lastWeekday(price.getDate());
        return new LatestSecurityPrice(day, price.getValue(), price.getHigh(), price.getLow(), price.getVolume());
    }

    private static List<SecurityPrice> closes(QuoteFeed feed, Security asked) throws Exception {
        QuoteFeedData data = feed.getHistoricalQuotes(asked, false);
        if (!data.getErrors().isEmpty()) throw data.getErrors().get(0);
        return List.copyOf(data.getPrices());
    }

    /**
     * Whether the close of the trading day before {@code quoteDay} is missing. Without a trading calendar the day
     * after a holiday looks like that too; the closing prices are then asked for once in vain.
     */
    public static boolean lacksCloseBefore(Security security, LocalDate quoteDay) {
        LocalDate expected = tradingDayBefore(security, quoteDay);
        List<SecurityPrice> prices = security.getPrices();
        for (int i = prices.size() - 1; i >= 0; i--) {
            LocalDate day = prices.get(i).getDate();
            if (day.isBefore(quoteDay)) return day.isBefore(expected);
        }
        return true;
    }

    /**
     * {@code closes}, and the one before the quote as the quote's own source states it if it is still missing: a feed
     * can have today's quote long before yesterday's close.
     */
    public static List<SecurityPrice> withCloseBefore(Security security, Quote quote, List<SecurityPrice> closes) {
        if (quote.previousClose() == null) return closes;
        LocalDate quoteDay = quote.price().getDate();
        LocalDate day = tradingDayBefore(security, quoteDay);
        SecurityPrice newest = Stream.concat(security.getPrices().stream(), closes.stream())
            .filter(p -> p.getDate().isBefore(quoteDay)).max(Comparator.comparing(SecurityPrice::getDate)).orElse(null);
        // The same price as the last known one: that day was a holiday, or nothing changed.
        if (newest != null && (!newest.getDate().isBefore(day) || newest.getValue() == quote.previousClose())) return closes;
        return Stream.concat(closes.stream(), Stream.of(new SecurityPrice(day, quote.previousClose()))).toList();
    }

    private static LocalDate tradingDayBefore(Security security, LocalDate day) {
        return tradesOnWeekends(security) ? day.minusDays(1) : lastWeekday(day.minusDays(1));
    }

    private static boolean tradesOnWeekends(Security security) {
        List<SecurityPrice> prices = security.getPrices();
        return prices.subList(Math.max(0, prices.size() - 10), prices.size()).stream()
            .anyMatch(p -> !lastWeekday(p.getDate()).equals(p.getDate()));
    }

    private static LocalDate lastWeekday(LocalDate day) {
        if (day.getDayOfWeek() == DayOfWeek.SATURDAY) return day.minusDays(1);
        return day.getDayOfWeek() == DayOfWeek.SUNDAY ? day.minusDays(2) : day;
    }
}
