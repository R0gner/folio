package dev.folio.core.search;

import dev.folio.core.QuoteSourceCatalog;
import dev.folio.core.model.Nullable;
import java.io.IOException;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import name.abuchen.portfolio.Messages;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.online.Factory;
import name.abuchen.portfolio.online.QuoteFeed;
import name.abuchen.portfolio.online.SecuritySearchProvider;
import name.abuchen.portfolio.online.SecuritySearchProvider.ResultItem;
import name.abuchen.portfolio.online.impl.CoinGeckoSearchProvider;
import name.abuchen.portfolio.online.impl.DivvyDiarySearchProvider;
import name.abuchen.portfolio.online.impl.EODHistoricalDataQuoteFeed;
import name.abuchen.portfolio.online.impl.EODHistoricalDataSearchProvider;
import name.abuchen.portfolio.online.impl.FinnhubQuoteFeed;
import name.abuchen.portfolio.online.impl.FinnhubSearchProvider;
import name.abuchen.portfolio.online.impl.LeewayQuoteFeed;
import name.abuchen.portfolio.online.impl.LeewaySearchProvider;
import name.abuchen.portfolio.online.impl.MarketIdentifierCodes;
import name.abuchen.portfolio.online.impl.PortfolioPerformanceSearchProvider;
import name.abuchen.portfolio.online.impl.PortfolioPerformanceSearchProvider.Parameter;
import name.abuchen.portfolio.online.impl.TwelveDataQuoteFeed;
import name.abuchen.portfolio.online.impl.TwelveDataSearchProvider;
import name.abuchen.portfolio.online.impl.YahooFinanceQuoteFeed;
import name.abuchen.portfolio.online.impl.YahooSearchProvider;
import name.abuchen.portfolio.util.Isin;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * One of PP's search providers, asked and read the way the global search needs it.
 *
 * @param id       id of the source in {@link QuoteSourceCatalog} where it has one, else its quote feed id
 * @param needsKey the provider answers every search with nothing as long as it has no API key
 */
public record SecuritySource(String id, String name, boolean needsKey, Asker asker) {

    private static final Logger log = LoggerFactory.getLogger(SecuritySource.class);

    /** Hits kept per source; the ranking decides which, not the source's order. */
    public static final int MAX_HITS = 50;

    /** Base currency no security has: a created security that carries it got it from the file, not from the source. */
    private static final String NOT_STATED = "XXX";

    @FunctionalInterface
    public interface Asker {
        List<ResultItem> ask(Lookup lookup) throws IOException;
    }

    private record KnownProvider(String id, boolean needsKey) {}

    private static final Map<Class<?>, KnownProvider> KNOWN = Map.of(
        PortfolioPerformanceSearchProvider.class, new KnownProvider(QuoteSourceCatalog.PP, false),
        YahooSearchProvider.class, new KnownProvider(YahooFinanceQuoteFeed.ID, false),
        CoinGeckoSearchProvider.class, new KnownProvider(QuoteSourceCatalog.COINGECKO, false),
        EODHistoricalDataSearchProvider.class, new KnownProvider(EODHistoricalDataQuoteFeed.ID, true),
        FinnhubSearchProvider.class, new KnownProvider(FinnhubQuoteFeed.ID, true),
        TwelveDataSearchProvider.class, new KnownProvider(TwelveDataQuoteFeed.ID, true),
        LeewaySearchProvider.class, new KnownProvider(LeewayQuoteFeed.ID, true),
        DivvyDiarySearchProvider.class, new KnownProvider(QuoteSourceCatalog.DIVVYDIARY, true));

    /** Every search provider PP core ships, in PP's order; one that Folio does not know yet is simply asked. */
    public static List<SecuritySource> ofPortfolioPerformance() {
        return Factory.getSearchProvider().stream().map(SecuritySource::of).toList();
    }

    private static SecuritySource of(SecuritySearchProvider provider) {
        KnownProvider known = KNOWN.getOrDefault(provider.getClass(),
            new KnownProvider(provider.getClass().getSimpleName(), false));
        String name = QuoteSourceCatalog.byId(known.id()).map(QuoteSourceCatalog.Source::name).orElse(provider.getName());
        Asker asker = switch (provider) {
            case PortfolioPerformanceSearchProvider pp -> lookup -> switch (lookup.kind()) {
                case TEXT -> pp.search(Parameter.QUERY, lookup.term());
                case ISIN -> pp.search(Parameter.ISIN, lookup.term());
                case SYMBOL -> pp.search(Parameter.SYMBOL, lookup.term());
                case COIN -> List.of();
            };
            case CoinGeckoSearchProvider coins -> lookup -> matchingCoins(coins.getCoins(), lookup);
            default -> lookup -> lookup.kind() == Lookup.Kind.COIN ? List.of() : provider.search(lookup.term());
        };
        return new SecuritySource(known.id(), name, known.needsKey(), asker);
    }

    /** PP's own coin filter is case-sensitive and ignores the symbol: "Btc" or "BITCOIN" would find nothing useful. */
    static List<ResultItem> matchingCoins(List<ResultItem> coins, Lookup lookup) {
        String term = lookup.term().toLowerCase(Locale.ROOT);
        return switch (lookup.kind()) {
            case COIN -> coins.stream().filter(c -> term.equals(c.getExchange())).toList();
            case TEXT -> coins.stream().filter(c -> term.equalsIgnoreCase(c.getSymbol()) || contains(c.getName(), term)
                || contains(c.getExchange(), term)).toList();
            case ISIN, SYMBOL -> List.of();
        };
    }

    private static boolean contains(@Nullable String text, String term) {
        return text != null && text.toLowerCase(Locale.ROOT).contains(term);
    }

    /** Asks the source; throws what went wrong even where PP's provider hides it. */
    public List<SourceHit> search(Lookup lookup) throws Exception {
        List<ResultItem> items = PpErrors.surface(() -> asker.ask(lookup));
        if (items == null) return List.of();
        List<SourceHit> hits = new ArrayList<>();
        for (ResultItem item : items) {
            if (isMoreResultsRow(item)) continue;
            SourceHit hit = read(item, lookup);
            if (hit != null) hits.add(hit);
        }
        if (lookup.kind() == Lookup.Kind.TEXT) {
            // stable: equally good hits keep the source's own order
            hits.sort(Comparator.comparing(h -> SearchRanking.of(lookup.term(), h)));
        }
        return List.copyOf(hits.subList(0, Math.min(MAX_HITS, hits.size())));
    }

    /** Whether the source refuses further requests for now. */
    public static boolean isRateLimit(Throwable e) {
        return QuoteSourceCatalog.isRateLimit(e);
    }

    /** PP's providers end a truncated hit list with a "More results available" row that is no security. */
    private static boolean isMoreResultsRow(ResultItem item) {
        return Messages.MsgMoreResultsAvailable.equals(item.getName())
            && SearchText.clean(item.getSymbol()) == null && SearchText.clean(item.getIsin()) == null;
    }

    private @Nullable SourceHit read(ResultItem item, Lookup lookup) {
        String isin = SearchText.clean(item.getIsin());
        if (isin != null) isin = isin.toUpperCase(Locale.ROOT);
        if (isin != null && !isin.matches(Isin.PATTERN)) isin = null;
        List<ResultItem> markets = item.getMarkets() == null || item.getMarkets().isEmpty() ? List.of(item) : item.getMarkets();
        // CoinGecko puts the coin's id where other sources put the exchange.
        String coin = QuoteSourceCatalog.COINGECKO.equals(id) ? SearchText.clean(item.getExchange()) : null;
        List<SourceHit.Listing> listings = new ArrayList<>(markets.size());
        for (ResultItem market : markets) {
            SourceHit.Listing listing = listing(market, coin != null);
            if (listing != null) listings.add(listing);
        }
        String name = SearchText.displayName(item.getName());
        if (name == null) name = listings.isEmpty() ? null : listings.get(0).ticker();
        if (name == null || listings.isEmpty()) return null;
        return new SourceHit(id, coin != null ? Lookup.coin(coin) : lookup, name, isin, SearchText.clean(item.getWkn()),
            coin != null ? SecurityTypes.CRYPTO : SecurityTypes.of(item.getType()), coin, List.copyOf(listings));
    }

    private @Nullable SourceHit.Listing listing(ResultItem market, boolean coin) {
        Client scratch = new Client();
        scratch.setBaseCurrency(NOT_STATED);
        Security created;
        try {
            created = market.create(scratch);
        } catch (RuntimeException e) {
            log.warn("Skipping an unreadable search hit of {}: {}", name, e.toString());
            return null;
        }
        String feed = SearchText.clean(created.getFeed());
        if (feed != null && (QuoteFeed.MANUAL.equals(feed) || QuoteSourceCatalog.DISCONTINUED_PORTFOLIO_REPORT.equals(feed)
                || Factory.getQuoteFeedProvider(feed) == null)) {
            feed = null;
        }
        String exchange = coin ? null : SearchText.clean(market.getExchange());
        String label = exchange == null ? null : SearchText.clean(MarketIdentifierCodes.getLabel(exchange));
        return new SourceHit.Listing(market, SearchText.clean(market.getSymbol()), currencies(market, created), exchange,
            label == null || label.equals(exchange) ? null : label, feed);
    }

    /**
     * What the source states, never PP's fallback: Yahoo's and Finnhub's hits create securities in the file's
     * base currency whatever the quotes are in.
     */
    private static List<String> currencies(ResultItem market, Security created) {
        String stated = SearchText.clean(market.getCurrencyCode());
        if (stated != null && stated.contains(",")) {
            return Arrays.stream(stated.split(",")).map(SearchText::currency).filter(java.util.Objects::nonNull).distinct().toList();
        }
        String currency = NOT_STATED.equals(created.getCurrencyCode()) ? null : SearchText.currency(created.getCurrencyCode());
        return currency == null ? List.of() : List.of(currency);
    }
}
