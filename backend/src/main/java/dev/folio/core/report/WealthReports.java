package dev.folio.core.report;

import dev.folio.core.PpNumberUtil;
import dev.folio.core.model.CoreModels.WealthReport;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.Transaction;
import name.abuchen.portfolio.model.TransactionPair;
import name.abuchen.portfolio.snapshot.ClientPerformanceSnapshot;
import name.abuchen.portfolio.snapshot.ClientPerformanceSnapshot.CategoryType;
import name.abuchen.portfolio.snapshot.PerformanceIndex;
import name.abuchen.portfolio.util.Interval;

/** The series of PP's statement of assets chart whose last day is the result of {@link CalculationReports}. */
public final class WealthReports {

    private WealthReports() {}

    public static WealthReport wealth(String fileId, Client rawClient, String filter,
                                      LocalDate from, LocalDate to, String requestedCurrency) {
        ReportScope scope = ReportScope.of(fileId, rawClient, filter, requestedCurrency);
        Interval interval = scope.interval(from, to);
        PerformanceIndex index = PerformanceIndex.forClient(scope.client(), scope.converter(), interval, new ArrayList<>());
        if (index.getFirstDataPoint().isEmpty()) {
            return new WealthReport(fileId, scope.filter(), scope.currency(), interval.getStart(), interval.getEnd(),
                List.of(), List.of(), List.of(), List.of(), List.of(), List.of(), List.of());
        }
        // PerformanceIndex has these three per day as well, but with dividends and interest after taxes and with the
        // bookings of the start day, so their sums miss the calculation.
        ClientPerformanceSnapshot snapshot = new ClientPerformanceSnapshot(scope.client(), scope.converter(), interval);
        LocalDate[] dates = index.getDates();
        return new WealthReport(fileId, scope.filter(), scope.currency(), interval.getStart(), interval.getEnd(),
            List.of(dates),
            amounts(index.getTotals()),
            amounts(index.calculateInvestedCapital()),
            amounts(index.calculateDelta()),
            amounts(runningTotal(snapshot.getEarnings(), CategoryType.EARNINGS, 1, dates, scope)),
            amounts(runningTotal(snapshot.getFees(), CategoryType.FEES, -1, dates, scope)),
            amounts(runningTotal(snapshot.getTaxes(), CategoryType.TAXES, -1, dates, scope)));
    }

    private static long[] runningTotal(List<TransactionPair<?>> pairs, CategoryType type, int sign, LocalDate[] dates,
                                       ReportScope scope) {
        long[] sums = new long[dates.length];
        for (TransactionPair<?> pair : pairs) {
            Transaction tx = pair.getTransaction();
            long day = ChronoUnit.DAYS.between(dates[0], tx.getDateTime().toLocalDate());
            // The index ends today, also when the period goes on.
            if (day < sums.length) {
                sums[(int) day] += sign * CalculationReports.share(tx, type, scope.converter()).getAmount();
            }
        }
        Arrays.parallelPrefix(sums, Long::sum);
        return sums;
    }

    private static List<Double> amounts(long[] values) {
        return Arrays.stream(values).mapToObj(PpNumberUtil::amount).toList();
    }
}
