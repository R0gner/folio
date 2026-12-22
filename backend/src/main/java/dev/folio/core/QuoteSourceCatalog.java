package dev.folio.core;

import dev.folio.core.model.Nullable;
import dev.folio.core.ops.Doc;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.Consumer;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.online.Factory;
import name.abuchen.portfolio.online.QuoteFeed;
import name.abuchen.portfolio.online.RateLimitExceededException;
import name.abuchen.portfolio.online.impl.AlphavantageQuoteFeed;
import name.abuchen.portfolio.online.impl.BinanceFuturesUsdsMarginedQuoteFeed;
import name.abuchen.portfolio.online.impl.BinanceQuoteFeed;
import name.abuchen.portfolio.online.impl.BitfinexQuoteFeed;
import name.abuchen.portfolio.online.impl.CoinGeckoQuoteFeed;
import name.abuchen.portfolio.online.impl.DivvyDiaryDividendFeed;
import name.abuchen.portfolio.online.impl.DivvyDiarySearchProvider;
import name.abuchen.portfolio.online.impl.EODHistoricalDataQuoteFeed;
import name.abuchen.portfolio.online.impl.EODHistoricalDataSearchProvider;
import name.abuchen.portfolio.online.impl.FinnhubQuoteFeed;
import name.abuchen.portfolio.online.impl.FinnhubSearchProvider;
import name.abuchen.portfolio.online.impl.GenericJSONQuoteFeed;
import name.abuchen.portfolio.online.impl.HTMLTableQuoteFeed;
import name.abuchen.portfolio.online.impl.KrakenQuoteFeed;
import name.abuchen.portfolio.online.impl.LeewayQuoteFeed;
import name.abuchen.portfolio.online.impl.LeewaySearchProvider;
import name.abuchen.portfolio.online.impl.MEXCQuoteFeed;
import name.abuchen.portfolio.online.impl.PortfolioPerformanceFeed;
import name.abuchen.portfolio.online.impl.QuandlQuoteFeed;
import name.abuchen.portfolio.online.impl.SiftingQuoteFeed;
import name.abuchen.portfolio.online.impl.TwelveDataQuoteFeed;
import name.abuchen.portfolio.online.impl.TwelveDataSearchProvider;
import name.abuchen.portfolio.online.impl.YahooFinanceQuoteFeed;
import name.abuchen.portfolio.util.WebAccess.WebAccessException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * The quote sources of PP core that need credentials, and how to hand them to PP.
 *
 * <p>PP core fetches the prices; the desktop app only injects API keys into its feed singletons
 * (Preference2EnvAddon) and keeps the PP account login in OAuthClient. This catalog mirrors that
 * wiring 1:1, keyed by the desktop preference names so a desktop {@code .prefs} file maps directly.
 * A new PP provider with a key is one entry here.
 */
public final class QuoteSourceCatalog {

    private static final Logger log = LoggerFactory.getLogger(QuoteSourceCatalog.class);

    public enum Kind { ACCOUNT, API_KEY }

    /**
     * @param id        stable id (the PP feed id where there is one)
     * @param kind      PP account login or API key(s)
     * @param keys      desktop preference keys holding the credentials (empty for ACCOUNT)
     * @param feedIds   quote feeds (security.feed / latestFeed) served by this source
     * @param required  false when the feed also works without a key (e.g. CoinGecko's free tier)
     */
    public record Source(String id, String name, Kind kind, List<String> keys, Set<String> feedIds,
                         boolean required, String helpUrl) {}

    public static final String PP = PortfolioPerformanceFeed.ID;

    private static final int TOO_MANY_REQUESTS = 429;
    public static final String COINGECKO = CoinGeckoQuoteFeed.ID;
    /** Dividend dates and master data only, no quotes. */
    public static final String DIVVYDIARY = "DIVVYDIARY";

    private static final List<Source> SOURCES = List.of(
        new Source(PP, "Portfolio Performance", Kind.ACCOUNT, List.of(), Set.of(PortfolioPerformanceFeed.ID), true,
            "https://www.portfolio-performance.info/"),
        new Source(EODHistoricalDataQuoteFeed.ID, "EODHD", Kind.API_KEY, List.of("EOD_HISTORICAL_DATA_API_KEY"),
            Set.of(EODHistoricalDataQuoteFeed.ID), true, "https://eodhd.com/"),
        new Source(AlphavantageQuoteFeed.ID, "Alpha Vantage", Kind.API_KEY, List.of("ALPHAVANTAGE_API_KEY"),
            Set.of(AlphavantageQuoteFeed.ID), true, "https://www.alphavantage.co/support/#api-key"),
        new Source(FinnhubQuoteFeed.ID, "Finnhub", Kind.API_KEY, List.of("FINNHUB_API_KEY"),
            Set.of(FinnhubQuoteFeed.ID), true, "https://finnhub.io/register"),
        new Source(TwelveDataQuoteFeed.ID, "Twelve Data", Kind.API_KEY, List.of("TWELVEDATA_API_KEY"),
            Set.of(TwelveDataQuoteFeed.ID), true, "https://twelvedata.com/"),
        new Source(LeewayQuoteFeed.ID, "Leeway", Kind.API_KEY, List.of("LEEWAY_API_KEY"),
            Set.of(LeewayQuoteFeed.ID), true, "https://leeway.tech/"),
        new Source(SiftingQuoteFeed.ID, "Sifting", Kind.API_KEY, List.of("SIFTING_API_KEY"),
            Set.of(SiftingQuoteFeed.ID), true, "https://sifting.io/"),
        new Source(QuandlQuoteFeed.ID, "Nasdaq Data Link (Quandl)", Kind.API_KEY, List.of("QUANDL_API_KEY"),
            Set.of(QuandlQuoteFeed.ID), true, "https://data.nasdaq.com/"),
        new Source(CoinGeckoQuoteFeed.ID, "CoinGecko", Kind.API_KEY,
            List.of("COINGECKO_API_KEY", "COINGECKO_DEMO_API_KEY"), Set.of(CoinGeckoQuoteFeed.ID), false,
            "https://www.coingecko.com/en/api"),
        new Source(DIVVYDIARY, "DivvyDiary", Kind.API_KEY, List.of("DIVVYDIARY_API_KEY"), Set.of(), false,
            "https://divvydiary.com/")
    );

    private static final Map<String, Consumer<String>> APPLY = new LinkedHashMap<>();

    /** The credentials currently handed to PP core, so {@link #redact} can mask them in provider errors. */
    private static final Map<String, String> APPLIED = new ConcurrentHashMap<>();

    static {
        APPLY.put("EOD_HISTORICAL_DATA_API_KEY", k -> {
            feed(EODHistoricalDataQuoteFeed.class).ifPresent(f -> f.setApiKey(k));
            Factory.getSearchProvider(EODHistoricalDataSearchProvider.class).setApiKey(k);
        });
        APPLY.put("ALPHAVANTAGE_API_KEY", k -> feed(AlphavantageQuoteFeed.class).ifPresent(f -> f.setApiKey(k)));
        APPLY.put("FINNHUB_API_KEY", k -> {
            feed(FinnhubQuoteFeed.class).ifPresent(f -> f.setApiKey(k));
            Factory.getSearchProvider(FinnhubSearchProvider.class).setApiKey(k);
        });
        APPLY.put("TWELVEDATA_API_KEY", k -> {
            feed(TwelveDataQuoteFeed.class).ifPresent(f -> f.setApiKey(k));
            Factory.getSearchProvider(TwelveDataSearchProvider.class).setApiKey(k);
        });
        APPLY.put("LEEWAY_API_KEY", k -> {
            feed(LeewayQuoteFeed.class).ifPresent(f -> f.setApiKey(k));
            Factory.getSearchProvider(LeewaySearchProvider.class).setApiKey(k);
        });
        APPLY.put("SIFTING_API_KEY", k -> feed(SiftingQuoteFeed.class).ifPresent(f -> f.setApiKey(k)));
        APPLY.put("QUANDL_API_KEY", k -> feed(QuandlQuoteFeed.class).ifPresent(f -> f.setApiKey(k)));
        APPLY.put("COINGECKO_API_KEY", k -> feed(CoinGeckoQuoteFeed.class).ifPresent(f -> f.setApiKey(k)));
        APPLY.put("COINGECKO_DEMO_API_KEY", k -> feed(CoinGeckoQuoteFeed.class).ifPresent(f -> f.setDemoApiKey(k)));
        APPLY.put("DIVVYDIARY_API_KEY", k -> {
            Factory.getDividendFeed(DivvyDiaryDividendFeed.class).setApiKey(k);
            Factory.getSearchProvider(DivvyDiarySearchProvider.class).setApiKey(k);
        });
    }

    private QuoteSourceCatalog() {}

    public static List<Source> sources() {
        return SOURCES;
    }

    public static Optional<Source> byId(String id) {
        return SOURCES.stream().filter(s -> s.id().equals(id)).findFirst();
    }

    /** Every desktop preference key Folio understands (the import ignores everything else). */
    public static Set<String> knownKeys() {
        Set<String> keys = new HashSet<>();
        SOURCES.forEach(s -> keys.addAll(s.keys()));
        return keys;
    }

    /** Hands one credential to PP's feed singletons; null or blank clears it. */
    public static void apply(String key, String value) {
        Consumer<String> setter = APPLY.get(key);
        if (setter == null) return;
        String v = value == null || value.isBlank() ? null : value.trim();
        if (v == null) APPLIED.remove(key);
        else APPLIED.put(key, v);
        try {
            setter.accept(v);
        } catch (RuntimeException e) {
            log.warn("Could not hand {} to PP core: {}", key, e.getMessage());
        }
    }

    /** Whether a provider refused because of its rate limit: some PP classes throw PP's exception, others wrap the HTTP error. */
    public static boolean isRateLimit(Throwable e) {
        for (Throwable t = e; t != null; t = t.getCause()) {
            if (t instanceof RateLimitExceededException
                || (t instanceof WebAccessException w && w.getHttpErrorCode() == TOO_MANY_REQUESTS)) return true;
        }
        return false;
    }

    /**
     * Provider errors often echo the request URL with the key (EODHD's {@code ?api_token=}); every
     * error text that is logged, stored or returned goes through here first.
     */
    public static String redact(String text) {
        if (text == null) return null;
        String out = text;
        for (String key : APPLIED.values()) {
            if (key.length() >= 4) out = out.replace(key, hint(key));
        }
        return out;
    }

    /** The masked form of a credential shown to users: {@code ••••1234}. */
    public static String hint(String value) {
        String v = value.trim();
        return v.length() <= 4 ? "••••" : "••••" + v.substring(v.length() - 4);
    }

    /**
     * Securities (active, not retired) per source that need its credentials, by historical or latest
     * feed. The PP feed decides itself which of its instruments need a login (sample symbols don't).
     */
    public static Map<String, Set<String>> usage(Client client) {
        Map<String, Set<String>> result = new LinkedHashMap<>();
        List<Security> active = client.getSecurities().stream().filter(s -> !s.isRetired()).toList();
        for (Source source : SOURCES) {
            Set<String> uuids = new HashSet<>();
            if (PP.equals(source.id())) {
                feed(PortfolioPerformanceFeed.class).ifPresent(f ->
                    f.requireAuthentication(active).forEach(s -> uuids.add(s.getUUID())));
                active.stream().filter(s -> PP.equals(s.getLatestFeed())).forEach(s -> uuids.add(s.getUUID()));
            } else {
                active.stream()
                    .filter(s -> serves(source, s.getFeed()) || serves(source, s.getLatestFeed()))
                    .forEach(s -> uuids.add(s.getUUID()));
            }
            if (!uuids.isEmpty()) result.put(source.id(), uuids);
        }
        return result;
    }

    /** Whether PP's quote service wants a login for this ticker; its sample tickers work without one. */
    public static boolean ppNeedsLogin(String ticker) {
        Security probe = new Security(ticker, null);
        probe.setFeed(PP);
        probe.setTickerSymbol(ticker);
        return feed(PortfolioPerformanceFeed.class).map(f -> !f.requireAuthentication(List.of(probe)).isEmpty()).orElse(true);
    }

    /** PP's discontinued Portfolio Report feed; its securities need another feed (e.g. PP's quote service). */
    public static final String DISCONTINUED_PORTFOLIO_REPORT = "PORTFOLIO-REPORT";

    /** Display name of a PP feed (PP's own label), the id when unknown. */
    public static String feedName(String feedId) {
        if (feedId == null) return "";
        QuoteFeed feed = Factory.getQuoteFeedProvider(feedId);
        String name = feed != null ? feed.getName() : null;
        return name != null && !name.isBlank() ? name : feedId;
    }

    /** The source whose credentials a feed id needs, if any. */
    public static Optional<Source> forFeed(String feedId) {
        if (feedId == null) return Optional.empty();
        return SOURCES.stream().filter(s -> s.feedIds().contains(feedId)).findFirst();
    }

    /** Result of a test fetch: {@code error} is null when the feed returned prices. */
    public record FeedTest(String securityName, String error) {}

    /**
     * Picks an active security of {@code client} that uses {@code source} (historical feed), so a key
     * can be tried on real data the user cares about.
     */
    public static Optional<Security> sampleSecurity(Client client, Source source) {
        return client.getSecurities().stream()
            .filter(s -> !s.isRetired() && serves(source, s.getFeed()))
            .findFirst();
    }

    /** One historical fetch through PP's feed; nothing is stored. */
    public static FeedTest testFetch(Security security) {
        QuoteFeed feed = Factory.getQuoteFeedProvider(security.getFeed());
        if (feed == null) return new FeedTest(security.getName(), "Unknown feed " + security.getFeed());
        try {
            var data = feed.getHistoricalQuotes(security, false);
            if (!data.getErrors().isEmpty()) {
                Exception e = data.getErrors().get(0);
                return new FeedTest(security.getName(), redact(e.getMessage() != null ? e.getMessage() : e.toString()));
            }
            return data.getPrices().isEmpty() && data.getLatestPrices().isEmpty()
                ? new FeedTest(security.getName(), "No prices returned")
                : new FeedTest(security.getName(), null);
        } catch (Exception e) {
            return new FeedTest(security.getName(), redact(e.getMessage() != null ? e.getMessage() : e.toString()));
        }
    }

    private static boolean serves(Source source, String feedId) {
        return feedId != null && source.feedIds().contains(feedId);
    }

    private static <F extends QuoteFeed> Optional<F> feed(Class<F> type) {
        try {
            return Optional.ofNullable(Factory.getQuoteFeed(type));
        } catch (RuntimeException e) {
            return Optional.empty();
        }
    }

    /** Feeds that answer during the trading day; the others only have closing prices. */
    private static final Set<String> LIVE_FEEDS = Set.of(YahooFinanceQuoteFeed.ID, "YAHOO-ADJUSTEDCLOSE",
        KrakenQuoteFeed.ID, BinanceQuoteFeed.ID, BinanceFuturesUsdsMarginedQuoteFeed.ID, BitfinexQuoteFeed.ID,
        MEXCQuoteFeed.ID, CoinGeckoQuoteFeed.ID, AlphavantageQuoteFeed.ID, TwelveDataQuoteFeed.ID, FinnhubQuoteFeed.ID,
        SiftingQuoteFeed.ID, PP);

    /** Exchange suffixes for which PP's feed never asks its service for a latest quote. */
    public static final Set<String> PP_WITHOUT_LATEST = Set.of(
        "AS", "AT", "BD", "BE", "BR", "CO", "DE", "DU", "F", "HA", "HE", "HM", "IR", "IS", "L", "LS", "MC",
        "ME", "MI", "MU", "OL", "PA", "PR", "RG", "SC", "ST", "SW", "SX", "TG", "TL", "VI", "VS", "WA");

    /** Whether a feed has quotes of the running day for {@code ticker}; false for pages, which depend on their setup. */
    public static boolean isLive(String feedId, @Nullable String ticker) {
        int dot = PP.equals(feedId) && ticker != null ? ticker.lastIndexOf('.') : -1;
        return LIVE_FEEDS.contains(feedId) && (dot < 0 || !PP_WITHOUT_LATEST.contains(ticker.substring(dot + 1)));
    }

    /** A quote feed of PP core as a choice for a security's historical or latest quotes. */
    public record QuoteFeedInfo(String id, String name, boolean urlBased,
        @Doc("Whether it answers during the trading day, not only with closing prices. PORTFOLIO-PERFORMANCE does so for "
            + "US tickers only, a page (`urlBased`) when it is set as `latestFeed`.") boolean live,
        @Doc("What the feed needs besides ticker and URL.") List<FeedSettings.FeedSetting> settings) {}

    public record QuoteFeedList(List<QuoteFeedInfo> feeds) {}

    private static final Set<String> URL_FEEDS = Set.of(HTMLTableQuoteFeed.ID, GenericJSONQuoteFeed.ID);

    /** Every quote feed PP core ships, in PP's order (manual first); `urlBased` ones need a feed URL. */
    public static QuoteFeedList feeds() {
        return new QuoteFeedList(Factory.getQuoteFeedProvider().stream()
            .map(f -> new QuoteFeedInfo(f.getId(), f.getName(), URL_FEEDS.contains(f.getId()),
                URL_FEEDS.contains(f.getId()) || isLive(f.getId(), null), FeedSettings.of(f.getId())))
            .toList());
    }
}
