package dev.folio.core.report;

import static dev.folio.core.CoreStrings.blankToNull;
import static dev.folio.core.PpNumberUtil.round2;

import dev.folio.core.PpNumberUtil;
import dev.folio.core.PriceRange;
import dev.folio.core.model.CoreModels.SecurityPerformanceItem;
import dev.folio.core.model.CoreModels.SecurityPerformanceReport;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.CostMethod;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.model.SecurityPrice;
import name.abuchen.portfolio.model.TaxesAndFees;
import name.abuchen.portfolio.money.Money;
import name.abuchen.portfolio.money.Quote;
import name.abuchen.portfolio.snapshot.security.LazySecurityPerformanceRecord;
import name.abuchen.portfolio.snapshot.security.LazySecurityPerformanceSnapshot;
import name.abuchen.portfolio.util.Interval;

/** Performance, capital gains, costs and dividend figures per security in a period (PP's Performance → Securities). */
public final class SecurityPerformanceReports {

    private SecurityPerformanceReports() {}

    public static SecurityPerformanceReport securities(String fileId, Client rawClient, String filter,
                                                       LocalDate from, LocalDate to, String requestedCurrency,
                                                       String costMethod) {
        ReportScope scope = ReportScope.of(fileId, rawClient, filter, requestedCurrency);
        Interval interval = scope.interval(from, to);
        String normalizedMethod = "moving_average".equalsIgnoreCase(costMethod) ? "moving_average" : "fifo";
        CostMethod method = "moving_average".equals(normalizedMethod) ? CostMethod.MOVING_AVERAGE : CostMethod.FIFO;

        List<LazySecurityPerformanceRecord> records =
            LazySecurityPerformanceSnapshot.create(scope.client(), scope.converter(), interval).getRecords();

        List<SecurityPerformanceItem> items = new ArrayList<>(records.size());
        for (LazySecurityPerformanceRecord rec : records) {
            Security sec = rec.getSecurity();
            long scaledShares = rec.getSharesHeld();
            boolean closed = scaledShares == 0L;

            SecurityPrice latestPrice = ReportSupport.quoteOrNull(rec.getLatestSecurityPrice());
            Double currentPrice = latestPrice != null ? PpNumberUtil.quoteValue(latestPrice.getValue()) : null;
            LocalDate currentPriceDate = latestPrice != null ? latestPrice.getDate() : null;

            Money marketValueMoney = rec.getMarketValue();
            Money costMoney = rec.getCost(method, TaxesAndFees.INCLUDED);
            Quote avgQuote = scaledShares > 0L ? rec.getCostPerSharesHeld(method, TaxesAndFees.INCLUDED) : null;
            Double averagePurchasePrice = avgQuote != null ? PpNumberUtil.quote(avgQuote) : null;

            Money dividendsMoney = rec.getSumOfDividends();
            int dividendPaymentsCount = rec.getDividendEventCount();

            Double holdingsGainPct = scaledShares > 0L && costMoney.getAmount() != 0L && latestPrice != null
                ? PpNumberUtil.rate(rec.getCapitalGainsOnHoldingsPercent(method))
                : null;
            Double dividendYieldOnCost = scaledShares > 0L && costMoney.getAmount() > 0L
                ? PpNumberUtil.rate(rec.getTotalRateOfReturnDiv(method))
                : null;
            Double dividendYieldOnMarketValue = scaledShares > 0L && marketValueMoney.getAmount() > 0L
                ? PpNumberUtil.rate((double) dividendsMoney.getAmount() / (double) marketValueMoney.getAmount())
                : null;
            Double dividendYieldPerYear = dividendPaymentsCount > 0
                ? PpNumberUtil.rate(rec.getRateOfReturnPerYear())
                : null;

            items.add(new SecurityPerformanceItem(
                sec.getUUID(),
                sec.getName(),
                blankToNull(sec.getIsin()),
                blankToNull(sec.getTickerSymbol()),
                blankToNull(sec.getCurrencyCode()),
                sec.isRetired(),
                closed,
                PpNumberUtil.shares(scaledShares),
                currentPrice,
                currentPriceDate,
                PriceRange.allTime(sec, interval.getEnd()),
                PriceRange.in(sec, interval),
                round2(PpNumberUtil.money(marketValueMoney)),
                round2(PpNumberUtil.money(costMoney)),
                averagePurchasePrice,
                round2(PpNumberUtil.money(rec.getDelta())),
                PpNumberUtil.rate(rec.getDeltaPercent()),
                PpNumberUtil.rate(rec.getTrueTimeWeightedRateOfReturn()),
                PpNumberUtil.rate(rec.getTrueTimeWeightedRateOfReturnAnnualized()),
                PpNumberUtil.rate(rec.getIrr()),
                round2(PpNumberUtil.money(rec.getUnrealizedCapitalGains(method).getCapitalGains())),
                round2(PpNumberUtil.money(rec.getRealizedCapitalGains(method).getCapitalGains())),
                round2(PpNumberUtil.money(rec.getCapitalGainsOnHoldings(method))),
                holdingsGainPct,
                round2(PpNumberUtil.money(dividendsMoney)),
                round2(PpNumberUtil.money(rec.getFees())),
                round2(PpNumberUtil.money(rec.getTaxes())),
                dividendYieldOnCost,
                dividendYieldOnMarketValue,
                dividendYieldPerYear,
                dividendPaymentsCount,
                rec.getLastDividendPayment(),
                rec.getPeriodicity().name()
            ));
        }

        items.sort(Comparator.comparingDouble(SecurityPerformanceItem::totalGain).reversed()
            .thenComparing(SecurityPerformanceItem::name, String.CASE_INSENSITIVE_ORDER));

        return new SecurityPerformanceReport(
            fileId,
            scope.filter(),
            scope.currency(),
            interval.getStart(),
            interval.getEnd(),
            normalizedMethod,
            List.copyOf(items)
        );
    }
}
