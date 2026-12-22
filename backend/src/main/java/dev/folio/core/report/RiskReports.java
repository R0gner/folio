package dev.folio.core.report;

import dev.folio.core.PpNumberUtil;
import dev.folio.core.model.CoreModels.DrawdownPoint;
import dev.folio.core.model.CoreModels.RiskFigures;
import dev.folio.core.model.CoreModels.RiskReport;
import dev.folio.core.model.CoreModels.RiskSpan;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import name.abuchen.portfolio.math.Risk;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.ClientProperties;
import name.abuchen.portfolio.snapshot.PerformanceIndex;
import name.abuchen.portfolio.util.Interval;

/** The figures of PP's risk widgets and its drawdown chart. */
public final class RiskReports {

    private RiskReports() {}

    public static RiskReport risk(String fileId, Client rawClient, String filter,
                                  LocalDate from, LocalDate to, String requestedCurrency) {
        ReportScope scope = ReportScope.of(fileId, rawClient, filter, requestedCurrency);
        PerformanceIndex index = PerformanceIndex.forClient(
            scope.client(), scope.converter(), scope.interval(from, to), new ArrayList<>());
        // A filtered view does not carry the properties of the file.
        double riskFreeRate = new ClientProperties(rawClient).getRiskFreeRateOfReturn();

        LocalDate[] dates = index.getDates();
        double[] drawdowns = index.getDrawdown().getMaxDrawdownSerie();
        List<DrawdownPoint> series = new ArrayList<>();
        if (index.getFirstDataPoint().isPresent()) {
            for (int i = 0; i < dates.length; i++) {
                series.add(new DrawdownPoint(dates[i], PpNumberUtil.weight(drawdowns[i])));
            }
        }
        Interval interval = index.getReportInterval();
        return new RiskReport(fileId, scope.filter(), scope.currency(), interval.getStart(), interval.getEnd(),
            series.isEmpty() ? nothingHeld(riskFreeRate) : figures(index, riskFreeRate), series);
    }

    private static RiskFigures nothingHeld(double riskFreeRate) {
        return new RiskFigures(null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null,
            PpNumberUtil.rate(riskFreeRate));
    }

    private static RiskFigures figures(PerformanceIndex index, double riskFreeRate) {
        LocalDate[] dates = index.getDates();
        Risk.Drawdown drawdown = index.getDrawdown();
        double[] drawdowns = drawdown.getMaxDrawdownSerie();
        double current = drawdowns[drawdowns.length - 1];
        // Without a loss PP reports the whole period as below a high for a constant value (a cash account).
        boolean lost = drawdown.getMaxDrawdown() > 0;
        Interval largest = drawdown.getIntervalOfMaxDrawdown();

        int lastHigh = lastHigh(index);
        int highestValue = highestValue(index.getTotals());

        // PP: fewer than two returns are nothing to measure a spread from, not an absence of risk. A total value
        // below zero has no volatility either (NaN), but PP then still answers 0 for the downside.
        Risk.Volatility volatility = index.getVolatility();
        boolean measurable = volatility.getCount() > 1 && Double.isFinite(volatility.getStandardDeviation());
        double annualized = volatility.getAnnualizedStandardDeviation();

        return new RiskFigures(
            PpNumberUtil.rate(-drawdown.getMaxDrawdown()),
            lost ? largest.getStart() : null,
            lost ? largest.getEnd() : null,
            lost ? recovered(dates, drawdowns, largest.getEnd()) : null,
            lost ? span(drawdown.getMaxDrawdownDuration(), dates, current) : null,
            lost ? span(drawdown.getLongestRecoveryTime(), dates, current) : null,
            PpNumberUtil.rate(current),
            dates[lastHigh],
            PpNumberUtil.rate(index.getAccumulatedPercentage()[lastHigh]),
            PpNumberUtil.amount(index.getTotals()[highestValue]),
            dates[highestValue],
            belowHighest(index.getTotals(), highestValue),
            measurable ? PpNumberUtil.rate(volatility.getStandardDeviation()) : null,
            measurable ? PpNumberUtil.rate(annualized) : null,
            measurable ? PpNumberUtil.rate(volatility.getSemiDeviation()) : null,
            measurable ? PpNumberUtil.rate((index.getPerformanceIRR() - riskFreeRate) / annualized) : null,
            PpNumberUtil.rate(riskFreeRate));
    }

    private static RiskSpan span(Interval interval, LocalDate[] dates, double current) {
        boolean open = current < 0 && interval.getEnd().equals(dates[dates.length - 1]);
        return new RiskSpan(interval.getStart(), interval.getEnd(), interval.getDays(), open);
    }

    private static LocalDate recovered(LocalDate[] dates, double[] drawdowns, LocalDate low) {
        for (int i = Arrays.binarySearch(dates, low) + 1; i < dates.length; i++) {
            if (drawdowns[i] == 0) return dates[i];
        }
        return null;
    }

    /** The day the drawdown is measured from: the first one with the highest return since the first holding. */
    private static int lastHigh(PerformanceIndex index) {
        double[] accumulated = index.getAccumulatedPercentage();
        int high = Arrays.binarySearch(index.getDates(), index.getFirstDataPoint().orElseThrow());
        for (int i = high + 1; i < accumulated.length; i++) {
            if (accumulated[i] > accumulated[high]) high = i;
        }
        return high;
    }

    private static Double belowHighest(long[] totals, int highest) {
        return totals[highest] <= 0 ? null : PpNumberUtil.rate(totals[totals.length - 1] / (double) totals[highest] - 1);
    }

    private static int highestValue(long[] totals) {
        int highest = 0;
        for (int i = 1; i < totals.length; i++) {
            if (totals[i] > totals[highest]) highest = i;
        }
        return highest;
    }
}
