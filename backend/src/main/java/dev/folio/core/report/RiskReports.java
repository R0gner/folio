package dev.folio.core.report;

import dev.folio.core.PpNumberUtil;
import dev.folio.core.model.CoreModels.DrawdownPoint;
import dev.folio.core.model.CoreModels.RiskFigures;
import dev.folio.core.model.CoreModels.RiskReport;
import dev.folio.core.model.CoreModels.RiskSpan;
import dev.folio.core.model.CoreModels.SecurityRisk;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import name.abuchen.portfolio.math.Risk;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.ClientProperties;
import name.abuchen.portfolio.model.PortfolioTransaction;
import name.abuchen.portfolio.snapshot.PerformanceIndex;
import name.abuchen.portfolio.snapshot.security.LazySecurityPerformanceRecord;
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

    /**
     * PP's risk columns of a security. Null when it was not held in {@code interval} (PP then answers 0 everywhere,
     * also for a dividend paid after the sale) or has no quote that could have moved.
     */
    static SecurityRisk ofSecurity(LazySecurityPerformanceRecord rec, Interval interval) {
        boolean held = rec.getLineItems().stream().anyMatch(item -> item.getSecurityPosition().isPresent()
            || item.getTransaction().filter(PortfolioTransaction.class::isInstance).isPresent());
        if (!held || ReportSupport.quoteOrNull(rec.getLatestSecurityPrice()) == null) return null;
        LocalDate[] dates = interval.getStart().datesUntil(interval.getEnd().plusDays(1)).toArray(LocalDate[]::new);
        return shared(rec.getDrawdown(), rec.getVolatility(), dates);
    }

    /** What PP measures for a security as well as for the whole portfolio. */
    private static SecurityRisk shared(Risk.Drawdown drawdown, Risk.Volatility volatility, LocalDate[] dates) {
        double[] drawdowns = drawdown.getMaxDrawdownSerie();
        // Without a loss PP reports the whole period as below a high for a constant value (a cash account).
        boolean lost = drawdown.getMaxDrawdown() > 0;
        Interval largest = drawdown.getIntervalOfMaxDrawdown();
        // PP: fewer than two returns are nothing to measure a spread from, not an absence of risk. A total value
        // below zero has no volatility either (NaN), but PP then still answers 0 for the downside.
        boolean measurable = volatility.getCount() > 1 && Double.isFinite(volatility.getStandardDeviation());
        return new SecurityRisk(
            PpNumberUtil.rate(-drawdown.getMaxDrawdown()),
            lost ? largest.getStart() : null,
            lost ? largest.getEnd() : null,
            lost ? recovered(dates, drawdowns, largest.getEnd()) : null,
            lost ? span(drawdown.getMaxDrawdownDuration(), dates, drawdowns[drawdowns.length - 1]) : null,
            measurable ? PpNumberUtil.rate(volatility.getStandardDeviation()) : null,
            measurable ? PpNumberUtil.rate(volatility.getAnnualizedStandardDeviation()) : null,
            measurable ? PpNumberUtil.rate(volatility.getSemiDeviation()) : null);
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
        SecurityRisk shared = shared(drawdown, index.getVolatility(), dates);

        int lastHigh = lastHigh(index);
        int highestValue = highestValue(index.getTotals());

        return new RiskFigures(
            shared.maxDrawdown(),
            shared.maxDrawdownHigh(),
            shared.maxDrawdownLow(),
            shared.maxDrawdownRecovered(),
            shared.longestDrawdown(),
            shared.longestDrawdown() != null ? span(drawdown.getLongestRecoveryTime(), dates, current) : null,
            PpNumberUtil.rate(current),
            dates[lastHigh],
            PpNumberUtil.rate(index.getAccumulatedPercentage()[lastHigh]),
            PpNumberUtil.amount(index.getTotals()[highestValue]),
            dates[highestValue],
            belowHighest(index.getTotals(), highestValue),
            shared.volatility(),
            shared.volatilityAnnualized(),
            shared.semiVolatility(),
            shared.volatility() != null
                ? PpNumberUtil.rate((index.getPerformanceIRR() - riskFreeRate)
                    / index.getVolatility().getAnnualizedStandardDeviation())
                : null,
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
