package dev.folio.core;

import dev.folio.core.ops.Doc;
import java.time.LocalDate;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import name.abuchen.portfolio.model.SecurityPrice;

/**
 * A quote source whose closes clearly differ from the stored ones of the same days, e.g. after another factor or
 * another path. PP core keeps older closes on purpose ({@code Security.addAllPrices} overwrites the last stored day
 * only), so the series gets a jump where the new source takes over until it is loaded again.
 */
public record HistoryDifference(
    @Doc("Newest day whose stored close differs and stays when quotes are refreshed.") LocalDate date,
    @Doc("The stored close.") double stored,
    @Doc("The close of the source.") double offered
) {

    /** The newest days decide: closes adjusted for dividends differ years ago without a jump today. */
    private static final int DAYS = 5;
    /** More than two exchanges differ on one day. */
    private static final double CLEARLY = 1.05;

    /** Empty when most of the newest common days agree; today's close is still moving. */
    public static Optional<HistoryDifference> between(List<SecurityPrice> stored, List<SecurityPrice> offered) {
        Map<LocalDate, Long> closes = new HashMap<>();
        stored.forEach(p -> closes.put(p.getDate(), p.getValue()));
        LocalDate today = LocalDate.now();
        List<SecurityPrice> common = offered.stream()
            .filter(p -> p.getValue() > 0 && p.getDate().isBefore(today) && closes.getOrDefault(p.getDate(), 0L) > 0)
            .sorted((a, b) -> b.getDate().compareTo(a.getDate())).limit(DAYS).toList();
        List<SecurityPrice> different = common.stream()
            .filter(p -> differs(closes.get(p.getDate()), p.getValue())).toList();
        if (different.isEmpty() || different.size() * 2 < common.size()) return Optional.empty();
        // The last stored day is the one a refresh overwrites: name one that stays.
        LocalDate lastStored = stored.get(stored.size() - 1).getDate();
        SecurityPrice latest = different.stream().filter(p -> p.getDate().isBefore(lastStored)).findFirst()
            .orElse(different.get(0));
        return Optional.of(new HistoryDifference(latest.getDate(),
            PpNumberUtil.quoteValue(closes.get(latest.getDate())), PpNumberUtil.quoteValue(latest.getValue())));
    }

    private static boolean differs(long a, long b) {
        return (double) Math.max(a, b) / Math.min(a, b) > CLEARLY;
    }
}
