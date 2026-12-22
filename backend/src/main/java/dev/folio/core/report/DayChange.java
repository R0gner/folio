package dev.folio.core.report;

import dev.folio.core.PpNumberUtil;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Collection;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.snapshot.ClientSnapshot;
import name.abuchen.portfolio.snapshot.PerformanceIndex;
import name.abuchen.portfolio.util.Interval;

/**
 * Change of the selection on its last day with prices. There is no trading calendar: the newest day on which a
 * security held at that day's close has a price decides, so weekends, holidays and a day without quotes yet show
 * the last trading day, while a security quoted every day makes every day count.
 *
 * @param total value at the end of that day
 * @param pct  ratio; null without a change to report
 * @param date the day the change belongs to; null when nothing is held or nothing held has a price
 */
record DayChange(double amount, Double pct, LocalDate date, double total) {

    private static final DayChange NONE = new DayChange(0.0, null, null, 0.0);

    static DayChange upTo(ReportScope scope, LocalDate reportEnd) {
        // PP's index stops at today, whatever the period's end.
        LocalDate today = LocalDate.now();
        LocalDate end = reportEnd.isAfter(today) ? today : reportEnd;

        LocalDate day = heldSecurities(scope, end).isEmpty() ? null : lastDayWithPrice(scope, end);
        return day == null ? NONE : on(scope, day);
    }

    static DayChange on(ReportScope scope, LocalDate day) {
        PerformanceIndex index = PerformanceIndex.forClient(
            scope.client(), scope.converter(), Interval.of(day.minusDays(1), day), new ArrayList<>());
        long[] totals = index.getTotals();
        long diff = totals[1] - totals[0] - index.getTransferals()[1];
        return new DayChange(PpNumberUtil.amount(diff), PpNumberUtil.rate(index.getDeltaPercentage()[1]), day,
            PpNumberUtil.amount(totals[1]));
    }

    /**
     * Holdings only change on booking days, so one PP snapshot answers for the whole stretch back to the booking
     * before it; only a stretch without any price of a held security needs a look at the one before.
     */
    private static LocalDate lastDayWithPrice(ReportScope scope, LocalDate end) {
        LocalDate day = newestPrice(scope.rawClient().getSecurities(), end);
        while (day != null) {
            LocalDate priced = newestPrice(heldSecurities(scope, day), day);
            LocalDate booked = lastDepotBooking(scope, day);
            if (booked == null || (priced != null && !priced.isBefore(booked))) return priced;
            day = newestPrice(scope.rawClient().getSecurities(), booked.minusDays(1));
        }
        return null;
    }

    private static Collection<Security> heldSecurities(ReportScope scope, LocalDate day) {
        return ClientSnapshot.create(scope.client(), scope.converter(), day)
            .getJointPortfolio().getPositionsBySecurity().keySet();
    }

    private static LocalDate newestPrice(Collection<Security> securities, LocalDate day) {
        return securities.stream()
            .map(s -> s.getSecurityPrice(day))
            // PP answers a day before the first price with that first price, and no prices at all with 0.
            .filter(p -> p.getValue() != 0 && !p.getDate().isAfter(day))
            .map(p -> p.getDate())
            .max(LocalDate::compareTo).orElse(null);
    }

    private static LocalDate lastDepotBooking(ReportScope scope, LocalDate day) {
        return scope.client().getPortfolios().stream()
            .flatMap(p -> p.getTransactions().stream())
            .map(t -> t.getDateTime().toLocalDate())
            .filter(d -> !d.isAfter(day))
            .max(LocalDate::compareTo).orElse(null);
    }
}
