package dev.folio.core;

import java.time.LocalDate;
import java.util.List;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.model.SecurityPrice;

/**
 * Latest price of a security as of a date and its change against the price before it (with daily
 * quotes: the previous trading day). Shared by the watchlist and the security page so both show
 * the same number.
 */
public record PriceChange(SecurityPrice latest, SecurityPrice previous) {

    public static PriceChange of(Security security, LocalDate asOf) {
        SecurityPrice last = security.getSecurityPrice(asOf);
        if (last == null || last.getValue() == 0) return new PriceChange(null, null);
        List<SecurityPrice> prices = security.getPrices();
        for (int i = prices.size() - 1; i >= 0; i--) {
            SecurityPrice p = prices.get(i);
            if (p.getDate().isBefore(last.getDate()) && p.getValue() != 0) return new PriceChange(last, p);
        }
        return new PriceChange(last, null);
    }

    public Double latestValue() {
        return latest != null ? PpNumberUtil.quoteValue(latest.getValue()) : null;
    }

    public LocalDate latestDate() {
        return latest != null ? latest.getDate() : null;
    }

    public LocalDate previousDate() {
        return previous != null ? previous.getDate() : null;
    }

    /** Ratio, e.g. 0.0082 for +0.82 %; null without a previous price. */
    public Double pct() {
        return previous != null ? (double) latest.getValue() / previous.getValue() - 1 : null;
    }
}
