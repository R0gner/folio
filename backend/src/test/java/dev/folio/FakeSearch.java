package dev.folio;

import dev.folio.core.model.SearchModels.QuotePreview;
import dev.folio.core.search.Lookup;
import dev.folio.core.search.OfferResolver;
import dev.folio.core.search.ResolvedOffer;
import dev.folio.core.search.SecuritySource;
import java.io.IOException;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.function.BiFunction;
import java.util.stream.Collectors;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.model.SecurityProperty;
import name.abuchen.portfolio.online.SecuritySearchProvider.ResultItem;
import name.abuchen.portfolio.util.WebAccess.WebAccessException;

/** Search sources that answer like PP's providers do, without network. */
final class FakeSearch {

    static final String BAYER = "DE000BAY0017";
    static final String VWCE = "IE00BK5BQT80";

    private FakeSearch() {}

    /** Every offer id stands for what {@code resolve} makes of it; there are no quotes. */
    static OfferResolver offering(BiFunction<String, Boolean, ResolvedOffer> resolve) {
        return new OfferResolver() {
            @Override
            public ResolvedOffer resolve(String offerId, boolean manualQuotes) {
                return resolve.apply(offerId, manualQuotes);
            }

            @Override
            public QuotePreview quotes(String offerId) {
                throw new UnsupportedOperationException();
            }
        };
    }

    /**
     * One result row. {@link #create} follows PP: a row without currency (Yahoo) falls back to the base currency
     * of the file.
     */
    record Item(String name, String symbol, String isin, String wkn, String type, String exchange, String currency,
                String feed, String feedUrl, List<ResultItem> markets) implements ResultItem {

        @Override public String getName() { return name; }
        @Override public String getSymbol() { return joined(markets.stream().map(ResultItem::getSymbol).toList(), symbol); }
        @Override public String getIsin() { return isin; }
        @Override public String getWkn() { return wkn; }
        @Override public String getType() { return type; }
        @Override public String getExchange() { return exchange; }
        @Override public String getSource() { return feed; }
        @Override public String getFeedId() { return feed; }
        @Override public String getCurrencyCode() { return joined(markets.stream().map(ResultItem::getCurrencyCode).toList(), currency); }
        @Override public List<ResultItem> getMarkets() { return markets; }

        private static String joined(List<String> parts, String own) {
            return parts.isEmpty() ? own : parts.stream().distinct().collect(Collectors.joining(", "));
        }

        @Override
        public Security create(Client client) {
            boolean coin = "COINGECKO".equals(feed);
            Security s = new Security(name, currency == null || coin ? client.getBaseCurrency() : currency);
            s.setTickerSymbol(symbol);
            s.setIsin(isin);
            s.setWkn(wkn);
            s.setFeed(feed);
            if (feedUrl != null) s.setFeedURL(feedUrl);
            if (coin) {
                s.setPropertyValue(SecurityProperty.Type.FEED, "COINGECKOCOINID", exchange);
                s.setLatestFeed("MANUAL");
            }
            return s;
        }
    }

    /** A hit of PP's search with its markets, each "ticker currency exchange". */
    static Item pp(String name, String isin, String type, String... markets) {
        List<ResultItem> listed = Arrays.stream(markets).map(m -> m.split(" "))
            .<ResultItem>map(m -> new Item(name, m[0], isin, null, type, m[2], m[1], "PP", null, List.of())).toList();
        return listed.size() == 1 ? (Item) listed.get(0)
            : new Item(name, null, isin, null, type, null, null, "PP", null, listed);
    }

    /** A row of Yahoo's search: no ISIN, no currency. */
    static Item yahoo(String name, String symbol, String exchange) {
        return new Item(name, symbol, null, null, "equity", exchange, null, "YAHOO", null, List.of());
    }

    static Item coin(String id, String name, String symbol) {
        return new Item(name, symbol, null, null, "cryptocurrency", id, "EUR, USD, GBP, CHF, JPY, XAU", "COINGECKO", null, List.of());
    }

    static Item moreResults() {
        return new Item(name.abuchen.portfolio.Messages.MsgMoreResultsAvailable, null, null, null, null, null, null, "YAHOO", null, List.of());
    }

    static final Item BAYER_AT_PP = pp("BAYER AG-REG", BAYER, "common stock",
        "BAYZF USD OOTC", "BAYN.DE EUR XETR", "BAYN.SW CHF XSWX", "BAYN.F EUR XFRA");

    /** A source that records what it was asked. */
    static final class Source implements SecuritySource.Asker {
        final String id;
        final SecuritySource.Asker answer;
        final List<Lookup> asked = Collections.synchronizedList(new ArrayList<>());

        Source(String id, SecuritySource.Asker answer) {
            this.id = id;
            this.answer = answer;
        }

        static Source of(String id, ResultItem... hits) {
            return new Source(id, lookup -> List.of(hits));
        }

        @Override
        public List<ResultItem> ask(Lookup lookup) throws IOException {
            asked.add(lookup);
            return answer.ask(lookup);
        }

        SecuritySource open() {
            return new SecuritySource(id, id, false, this);
        }

        SecuritySource keyed() {
            return new SecuritySource(id, id, true, this);
        }
    }

    static WebAccessException http(int status) {
        return new WebAccessException("https://provider.example/search -> " + status, status, List.of(), "");
    }
}
