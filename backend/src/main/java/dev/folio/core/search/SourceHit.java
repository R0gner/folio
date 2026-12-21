package dev.folio.core.search;

import dev.folio.core.model.Nullable;
import java.util.List;
import java.util.Objects;
import name.abuchen.portfolio.online.SecuritySearchProvider.ResultItem;
import name.abuchen.portfolio.util.Isin;

/**
 * One security as a single source describes it, cleaned but not yet merged with the other sources.
 *
 * @param lookup asking the source this again yields the hit (kept in every offer id)
 * @param isin   as the source states it, see {@link #knownIsin()}
 * @param coin   coin id of a crypto hit; its ticker says nothing about identity (many coins are called BTC)
 */
public record SourceHit(
    String sourceId,
    Lookup lookup,
    String name,
    @Nullable String isin,
    @Nullable String wkn,
    String type,
    @Nullable String coin,
    List<Listing> listings
) {

    /**
     * @param item       PP's own result row, which creates the security exactly like PP desktop
     * @param currencies currencies the source states: none (Yahoo), one, or many to choose from (CoinGecko)
     * @param feed       PP quote feed the created security gets, null when the source has no quotes
     */
    public record Listing(
        ResultItem item,
        @Nullable String ticker,
        List<String> currencies,
        @Nullable String exchange,
        @Nullable String exchangeName,
        @Nullable String feed
    ) {}

    /**
     * The ISIN even where the source does not state it: Yahoo answers a search for an ISIN with the right ticker
     * and never mentions the ISIN, and some of its tickers are one (IE00BK5BQT80.SG).
     */
    public @Nullable String knownIsin() {
        if (isin != null || coin != null) return isin;
        if (lookup.kind() == Lookup.Kind.ISIN) return lookup.term();
        return listings.stream().map(Listing::ticker).filter(Objects::nonNull).map(SearchText::baseSymbol)
            .filter(Isin::isValid).findFirst().orElse(null);
    }
}
