package dev.folio.core.search;

/**
 * One question to a search source. Equal lookups share their running request and their cached answer.
 *
 * @param term what to ask for: the user's text, an ISIN, a ticker as the source writes it, or a coin id
 */
public record Lookup(Kind kind, String term) {

    public enum Kind { TEXT, ISIN, SYMBOL, COIN }

    public static Lookup text(String term) {
        return new Lookup(Kind.TEXT, term);
    }

    public static Lookup isin(String isin) {
        return new Lookup(Kind.ISIN, isin);
    }

    public static Lookup symbol(String ticker) {
        return new Lookup(Kind.SYMBOL, ticker);
    }

    public static Lookup coin(String coinId) {
        return new Lookup(Kind.COIN, coinId);
    }
}
