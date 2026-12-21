package dev.folio.core.search;

import dev.folio.core.CoreStrings;
import dev.folio.core.QuoteSourceCatalog;
import dev.folio.core.model.Nullable;
import java.util.Collection;
import java.util.List;
import java.util.Locale;
import java.util.Objects;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.model.SecurityProperty;
import name.abuchen.portfolio.online.impl.CoinGeckoQuoteFeed;

/** What the search needs to know about a portfolio file, copied out of it so no lock is held while sources answer. */
public record FileView(@Nullable String baseCurrency, List<Known> securities) {

    /** The search without a file: no base currency, nothing known. */
    public static final FileView NONE = new FileView(null, List.of());

    /** @param coin CoinGecko's coin id, where the security has one */
    public record Known(String uuid, String name, @Nullable String isin, @Nullable String wkn, @Nullable String ticker,
                        @Nullable String currency, @Nullable String coin) {}

    public static FileView of(Client client) {
        return new FileView(client.getBaseCurrency(), client.getSecurities().stream().map(FileView::known).toList());
    }

    public static Known known(Security s) {
        String isin = CoreStrings.trimToNull(s.getIsin());
        String coin = QuoteSourceCatalog.COINGECKO.equals(s.getFeed())
            ? s.getPropertyValue(SecurityProperty.Type.FEED, CoinGeckoQuoteFeed.COINGECKO_COIN_ID).orElse(null) : null;
        return new Known(s.getUUID(), s.getName(), isin == null ? null : isin.toUpperCase(Locale.ROOT),
            CoreStrings.trimToNull(s.getWkn()), CoreStrings.trimToNull(s.getTickerSymbol()), s.getCurrencyCode(), coin);
    }

    /** The security of the file that {@code other} would duplicate. */
    public @Nullable Known find(Known other) {
        return find(other.isin(), other.coin(),
            other.ticker() == null ? List.of() : List.of(new Quoted(other.ticker(), other.currency())));
    }

    /** A ticker with its currency, null when it is not stated. */
    record Quoted(String ticker, @Nullable String currency) {}

    /**
     * The security of the file a hit stands for: the same ISIN, else the same ticker in the same currency. Coins
     * go by their coin id instead of the ticker, which many of them share.
     */
    @Nullable Known find(@Nullable String isin, @Nullable String coin, Collection<Quoted> listings) {
        if (isin != null) {
            for (Known k : securities) if (isin.equals(k.isin())) return k;
        }
        for (Known k : securities) {
            if (isin != null && k.isin() != null) continue;
            boolean coins = coin != null || k.coin() != null;
            if (coins ? !Objects.equals(coin, k.coin()) : k.ticker() == null) continue;
            for (Quoted q : listings) {
                boolean sameTicker = coins || k.ticker().equalsIgnoreCase(q.ticker());
                if (sameTicker && (q.currency() == null || q.currency().equals(k.currency()))) return k;
            }
        }
        return null;
    }
}
