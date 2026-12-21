package dev.folio.core.report;

import dev.folio.core.PpNumberUtil;
import dev.folio.core.model.CoreModels.MonthlyReturnsReport;
import dev.folio.core.model.CoreModels.YearReturns;
import java.time.LocalDate;
import java.time.Year;
import java.time.YearMonth;
import java.time.temporal.TemporalAdjusters;
import java.util.ArrayList;
import java.util.List;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.snapshot.PerformanceIndex;
import name.abuchen.portfolio.util.Interval;

/** Returns per month and year, the figures of PP's performance heatmap. */
public final class MonthlyReturnsReports {

    private MonthlyReturnsReports() {}

    public static MonthlyReturnsReport monthly(String fileId, Client rawClient, String filter,
                                               LocalDate from, LocalDate to, String requestedCurrency) {
        ReportScope scope = ReportScope.of(fileId, rawClient, filter, requestedCurrency);
        PerformanceIndex index = PerformanceIndex.forClient(
            scope.client(), scope.converter(), fullMonths(scope.interval(from, to)), new ArrayList<>());

        // PP shows 0 % for the months before the first holding; they have no return, so they stay empty here.
        Interval held = index.getFirstHoldingInterval();
        List<YearReturns> years = new ArrayList<>();
        for (Year year : held.getYears()) {
            List<Double> months = new ArrayList<>(12);
            for (int m = 1; m <= 12; m++) {
                YearMonth month = year.atMonth(m);
                Interval interval = Interval.of(month.atDay(1).minusDays(1), month.atEndOfMonth());
                months.add(held.intersects(interval) ? PpNumberUtil.rate(index.getPerformance(interval)) : null);
            }
            double total = index.getPerformance(Interval.of(year.atDay(1).minusDays(1), year.atMonth(12).atEndOfMonth()));
            years.add(new YearReturns(year.getValue(), months, PpNumberUtil.weight(total)));
        }

        Interval actual = index.getActualInterval();
        return new MonthlyReturnsReport(fileId, scope.filter(), scope.currency(), actual.getStart(), actual.getEnd(), years);
    }

    /** From the close of the month before the first one to the end of the last one (PP cuts off the future). */
    private static Interval fullMonths(Interval interval) {
        LocalDate start = interval.getStart();
        return Interval.of(
            start.getDayOfMonth() == start.lengthOfMonth() ? start : start.withDayOfMonth(1).minusDays(1),
            interval.getEnd().with(TemporalAdjusters.lastDayOfMonth()));
    }
}
