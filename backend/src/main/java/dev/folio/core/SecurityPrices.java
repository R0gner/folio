package dev.folio.core;

import static dev.folio.core.CoreStrings.blankToNull;

import dev.folio.core.model.Nullable;
import dev.folio.core.ops.AttributeOps;
import dev.folio.core.ops.AttributeOps.LimitState;
import dev.folio.core.ops.Doc;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.function.UnaryOperator;
import java.util.stream.Stream;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.Security;

/** The price figures of securities that lists offer as columns: latest price, changes, all-time high, limit. */
public final class SecurityPrices {

    private SecurityPrices() {}

    /**
     * Price change periods, counted back from the latest price's date (like 1D: stale or delisted quotes
     * still show how the security moved over that span). YTD is calendar based: since the last price of
     * the year before today's.
     */
    private static final Map<String, UnaryOperator<LocalDate>> PERIODS = new LinkedHashMap<>();

    static {
        PERIODS.put("1W", d -> d.minusWeeks(1));
        PERIODS.put("1M", d -> d.minusMonths(1));
        PERIODS.put("3M", d -> d.minusMonths(3));
        PERIODS.put("6M", d -> d.minusMonths(6));
        PERIODS.put("YTD", d -> LocalDate.of(d.getYear() - 1, 12, 31));
        PERIODS.put("1Y", d -> d.minusYears(1));
        PERIODS.put("3Y", d -> d.minusYears(3));
        PERIODS.put("5Y", d -> d.minusYears(5));
    }

    /** "1D" is the change against the price before the latest one (usually the previous trading day). */
    public static final List<String> PERIOD_CODES = Stream.concat(Stream.of("1D"), PERIODS.keySet().stream()).toList();

    /** Price change of one period: ratio of the latest price to the reference price, and that price's date. */
    public record PeriodChange(
        @Doc(value = "Period code.", allowed = {"1D", "1W", "1M", "3M", "6M", "YTD", "1Y", "3Y", "5Y"}) String period,
        @Doc("Ratio, e.g. 0.0082 for +0.82 %; null without a price that old.") Double pct,
        @Nullable LocalDate since
    ) {}

    /** One security with its latest price, its price change over every period, its all-time high and its limit. */
    public record SecurityPriceFigures(
        String uuid, String name, @Nullable String isin, @Nullable String ticker, @Nullable String currency,
        boolean retired,
        Double latestPrice, @Nullable LocalDate latestPriceDate, Double changePct, @Nullable LocalDate previousPriceDate,
        List<PeriodChange> changes,
        @Doc("Highest and lowest price ever; null without prices.") @Nullable PriceRange allTimeRange,
        @Doc("The limit price that is reached, or else the closest one; null without any.") @Nullable LimitState limit
    ) {}

    public record SecurityPricesReport(String fileId, LocalDate asOf, List<SecurityPriceFigures> securities) {}

    /** Every security of the file with its prices up to {@code asOf} (null: today). */
    public static SecurityPricesReport report(String fileId, Client client, LocalDate asOf) {
        LocalDate date = asOf != null ? asOf : LocalDate.now();
        return new SecurityPricesReport(fileId, date, of(client, client.getSecurities(), date));
    }

    public static List<SecurityPriceFigures> of(Client client, List<Security> securities, LocalDate asOf) {
        Map<String, LimitState> limits = new LinkedHashMap<>();
        for (LimitState limit : AttributeOps.limits(client, asOf)) {
            limits.merge(limit.uuid(), limit, (a, b) -> CLOSEST.compare(a, b) <= 0 ? a : b);
        }
        return securities.stream().map(s -> of(s, asOf, limits.get(s.getUUID()))).toList();
    }

    private static final Comparator<LimitState> CLOSEST = Comparator.comparing(LimitState::reached).reversed()
        .thenComparingDouble(l -> l.distance() == null ? Double.MAX_VALUE : Math.abs(l.distance()));

    private static SecurityPriceFigures of(Security s, LocalDate asOf, LimitState limit) {
        PriceChange price = PriceChange.of(s, asOf);
        List<PeriodChange> changes = new ArrayList<>();
        changes.add(new PeriodChange("1D", price.pct(), price.previousDate()));
        LocalDate latest = price.latestDate();
        PERIODS.forEach((code, back) -> {
            LocalDate reference = latest == null ? asOf : back.apply("YTD".equals(code) ? asOf : latest);
            PriceChange p = PriceChange.since(s, asOf, reference);
            changes.add(new PeriodChange(code, p.pct(), p.previousDate()));
        });
        return new SecurityPriceFigures(s.getUUID(), s.getName(), blankToNull(s.getIsin()), blankToNull(s.getTickerSymbol()),
            s.getCurrencyCode(), s.isRetired(), price.latestValue(), price.latestDate(), price.pct(),
            price.previousDate(), changes, PriceRange.allTime(s, asOf), limit);
    }
}
