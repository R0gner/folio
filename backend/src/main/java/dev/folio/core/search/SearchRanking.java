package dev.folio.core.search;

import dev.folio.core.model.Nullable;
import java.util.Collection;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/**
 * How well a security matches what the user typed. PP's sources do not rank for that: PP returns BMW
 * ("BAYERISCHE ...") before Bayer for "bayer".
 */
record SearchRanking(int tier, int typeRank, int closeness) implements Comparable<SearchRanking> {

    static final int EXACT_ID = 0;
    static final int NAME_STARTS = 1;
    static final int WORD_STARTS = 2;
    /** Only the source knows why it is a hit. */
    static final int REST = 3;

    /**
     * Coins that mean what a user types. Symbols are not unique (dozens of coins are called BTC) and the coin
     * list has no market value to go by; this is the selection PP core ships for its former coin feed.
     */
    private static final Set<String> MAIN_COINS = Set.of("aave", "algorand", "bitcoin", "bitcoin-cash", "bittensor",
        "cardano", "chainlink", "dogecoin", "ethereum", "fetch-ai", "hedera-hashgraph", "litecoin", "matic-network",
        "near", "ondo-finance", "polkadot", "render-token", "ripple", "shiba-inu", "solana", "stellar", "sui",
        "tether", "tron", "vechain");

    private static final Comparator<SearchRanking> ORDER = Comparator.comparingInt(SearchRanking::tier)
        .thenComparingInt(SearchRanking::typeRank).thenComparingInt(SearchRanking::closeness);

    @Override
    public int compareTo(SearchRanking other) {
        return ORDER.compare(this, other);
    }

    static SearchRanking of(String query, Collection<String> names, @Nullable String isin, @Nullable String wkn,
                            Collection<String> tickers, String type, @Nullable String coin) {
        // PP lists hundreds of a company's bonds under the company's name; they never bury its shares.
        int typeRank = SecurityTypes.BOND.equals(type) || SecurityTypes.OTHER.equals(type) ? 1 : 0;
        String id = query.trim().toUpperCase(Locale.ROOT);
        boolean exact = id.equals(isin) || id.equals(wkn) || id.equals(germanWkn(isin));
        boolean symbol = tickers.stream().anyMatch(t -> id.equalsIgnoreCase(t) || id.equalsIgnoreCase(SearchText.baseSymbol(t)));
        // A coin's symbol identifies nothing, so it counts as a good name match only.
        if (exact || (symbol && coin == null)) return new SearchRanking(EXACT_ID, typeRank, 0);

        String q = SearchText.fold(query);
        int tier = REST;
        int closeness = 9;
        if (!q.isEmpty()) {
            for (String name : names) {
                String folded = SearchText.fold(name);
                int t = folded.startsWith(q) ? NAME_STARTS : (" " + folded).contains(" " + q) ? WORD_STARTS : REST;
                int c = SearchText.withoutLegalForm(folded).equals(SearchText.withoutLegalForm(q)) ? 0
                    : (folded + " ").startsWith(q + " ") ? 2 : 3;
                if (t < tier || (t == tier && c < closeness)) {
                    tier = t;
                    closeness = c;
                }
            }
        }
        if (symbol && (tier > NAME_STARTS || closeness > 1)) {
            tier = NAME_STARTS;
            closeness = 1;
        }
        if (coin != null && !MAIN_COINS.contains(coin)) closeness += 10;
        return new SearchRanking(tier, typeRank, closeness);
    }

    static SearchRanking of(String query, SourceHit hit) {
        return of(query, List.of(hit.name()), hit.isin(), hit.wkn(),
            hit.listings().stream().map(SourceHit.Listing::ticker).filter(java.util.Objects::nonNull).toList(),
            hit.type(), hit.coin());
    }

    /** German ISINs hold the WKN: DE0007164600 is WKN 716460. */
    private static @Nullable String germanWkn(@Nullable String isin) {
        return isin != null && isin.startsWith("DE000") && isin.length() == 12 ? isin.substring(5, 11) : null;
    }
}
