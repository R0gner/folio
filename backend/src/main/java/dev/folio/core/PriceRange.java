package dev.folio.core;

import dev.folio.core.ops.Doc;
import java.time.LocalDate;
import java.util.List;
import name.abuchen.portfolio.math.AllTimeHigh;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.model.SecurityPrice;
import name.abuchen.portfolio.util.Interval;

/** Highest and lowest price of a security in a span, in its quote currency, as PP's price columns count them. */
public record PriceRange(
    double high,
    LocalDate highDate,
    double low,
    LocalDate lowDate,
    @Doc("Distance of the last price of the span to the high, e.g. -0.12 for 12 % below; 0 at the high.") double fromHigh
) {

    /** Over the prices after {@code interval}'s start up to its end; null without any. */
    public static PriceRange in(Security security, Interval interval) {
        AllTimeHigh prices = new AllTimeHigh(security, interval);
        // 0 is PP's placeholder for "no quote".
        if (prices.getHigh() == null || prices.getHigh() == 0L) return null;
        return new PriceRange(
            PpNumberUtil.quoteValue(prices.getHigh()), prices.getHighDate(),
            PpNumberUtil.quoteValue(prices.getLow()), prices.getLowDate(),
            PpNumberUtil.rate(prices.getDistance()));
    }

    /** Over every price up to {@code asOf}; null without any. */
    public static PriceRange allTime(Security security, LocalDate asOf) {
        List<SecurityPrice> prices = security.getPricesIncludingLatest();
        if (prices.isEmpty() || prices.get(0).getDate().isAfter(asOf)) return null;
        return in(security, Interval.of(prices.get(0).getDate().minusDays(1), asOf));
    }
}
