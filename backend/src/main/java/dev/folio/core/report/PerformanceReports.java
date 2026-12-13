package dev.folio.core.report;

import static dev.folio.core.PpNumberUtil.round2;

import dev.folio.core.PpNumberUtil;
import dev.folio.core.model.CoreModels.CashflowDay;
import dev.folio.core.model.CoreModels.CashflowItem;
import dev.folio.core.model.CoreModels.PerformanceKpis;
import dev.folio.core.model.CoreModels.PerformancePoint;
import dev.folio.core.model.CoreModels.PerformanceReport;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import name.abuchen.portfolio.math.Risk;
import name.abuchen.portfolio.model.Account;
import name.abuchen.portfolio.model.AccountTransaction;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.Portfolio;
import name.abuchen.portfolio.model.PortfolioTransaction;
import name.abuchen.portfolio.model.Transaction;
import name.abuchen.portfolio.model.TransactionPair;
import name.abuchen.portfolio.money.CurrencyConverter;
import name.abuchen.portfolio.snapshot.PerformanceIndex;
import name.abuchen.portfolio.util.Interval;

/** Performance index series (TTWROR, invested capital, deltas) with KPIs and the cash flows behind each transfer. */
public final class PerformanceReports {

    private PerformanceReports() {}

    public static PerformanceReport performance(String fileId, Client rawClient, String filter,
                                                LocalDate from, LocalDate to, String requestedCurrency) {
        ReportScope scope = ReportScope.of(fileId, rawClient, filter, requestedCurrency);
        Client client = scope.client();
        Interval interval = scope.interval(from, to);

        List<Exception> warnings = new ArrayList<>();
        PerformanceIndex index = PerformanceIndex.forClient(client, scope.converter(), interval, warnings);

        LocalDate[] dates = index.getDates();
        long[] totals = index.getTotals();
        long[] invested = index.calculateAbsoluteInvestedCapital();
        double[] accumulated = index.getAccumulatedPercentage();
        long[] deltas = index.calculateAbsoluteDelta();
        long[] transfers = index.getTransferals();

        List<PerformancePoint> series = new ArrayList<>(dates.length);
        Map<LocalDate, Double> nonZeroTransferByDate = new LinkedHashMap<>();
        double netTransfersSum = 0.0;
        for (int i = 0; i < dates.length; i++) {
            double transfer = PpNumberUtil.amount(transfers[i]);
            // PP values the first day's flows into the start value (totals[0]); counting them again
            // would break endValue - startValue - netTransfers == absoluteGain.
            if (i > 0) {
                netTransfersSum += transfer;
            }
            if (transfers[i] != 0L) {
                nonZeroTransferByDate.put(dates[i], round2(transfer));
            }
            series.add(new PerformancePoint(
                dates[i],
                PpNumberUtil.amount(totals[i]),
                PpNumberUtil.amount(invested[i]),
                PpNumberUtil.rate(accumulated[i]),
                PpNumberUtil.amount(deltas[i]),
                transfer
            ));
        }

        List<CashflowDay> cashflows = buildCashflowDays(client, scope.converter(), nonZeroTransferByDate);

        double startValue = totals.length > 0 ? PpNumberUtil.amount(totals[0]) : 0.0;
        double endValue = totals.length > 0 ? PpNumberUtil.amount(totals[totals.length - 1]) : 0.0;
        double absoluteGain = index.getClientPerformanceSnapshot()
            .map(ps -> PpNumberUtil.money(ps.getAbsoluteDelta()))
            .orElse(endValue - startValue - netTransfersSum);

        Risk.Drawdown drawdown = index.getDrawdown();
        Risk.Volatility volatility = index.getVolatility();
        Interval ddInterval = drawdown != null ? drawdown.getIntervalOfMaxDrawdown() : null;

        PerformanceKpis kpis = new PerformanceKpis(
            round2(startValue),
            round2(endValue),
            round2(netTransfersSum),
            round2(absoluteGain),
            PpNumberUtil.rate(index.getFinalAccumulatedPercentage()),
            PpNumberUtil.rate(index.getFinalAccumulatedAnnualizedPercentage()),
            PpNumberUtil.rate(index.getPerformanceIRR()),
            volatility != null ? PpNumberUtil.rate(volatility.getStandardDeviation()) : null,
            drawdown != null ? PpNumberUtil.rate(-Math.abs(drawdown.getMaxDrawdown())) : null,
            ddInterval != null ? ddInterval.getStart() : null,
            ddInterval != null ? ddInterval.getEnd() : null
        );

        return new PerformanceReport(
            fileId,
            scope.filter(),
            scope.currency(),
            interval.getStart(),
            interval.getEnd(),
            kpis,
            series,
            cashflows
        );
    }

    private static List<CashflowDay> buildCashflowDays(Client client, CurrencyConverter converter,
                                                       Map<LocalDate, Double> nonZeroTransferByDate) {
        if (nonZeroTransferByDate.isEmpty()) {
            return List.of();
        }
        Map<LocalDate, List<CashflowItem>> itemsByDate = new HashMap<>();
        for (TransactionPair<?> pair : client.getAllTransactions()) {
            Transaction tx = pair.getTransaction();
            LocalDate date = tx.getDateTime().toLocalDate();
            if (!nonZeroTransferByDate.containsKey(date)) {
                continue;
            }
            if (tx instanceof AccountTransaction at) {
                AccountTransaction.Type type = at.getType();
                if (type != AccountTransaction.Type.DEPOSIT && type != AccountTransaction.Type.REMOVAL) {
                    continue;
                }
                double amt = round2(PpNumberUtil.money(converter.convert(date, at.getMonetaryAmount())));
                double signed = type == AccountTransaction.Type.REMOVAL ? -Math.abs(amt) : Math.abs(amt);
                String label = pair.getOwner() instanceof Account a ? a.getName() : "Account";
                itemsByDate.computeIfAbsent(date, k -> new ArrayList<>())
                    .add(new CashflowItem(type.name(), label, signed));
            } else if (tx instanceof PortfolioTransaction pt) {
                PortfolioTransaction.Type type = pt.getType();
                if (type != PortfolioTransaction.Type.DELIVERY_INBOUND
                        && type != PortfolioTransaction.Type.DELIVERY_OUTBOUND) {
                    continue;
                }
                double amt = round2(PpNumberUtil.money(converter.convert(date, pt.getMonetaryAmount())));
                double signed = type == PortfolioTransaction.Type.DELIVERY_OUTBOUND ? -Math.abs(amt) : Math.abs(amt);
                String label = pt.getSecurity() != null
                    ? pt.getSecurity().getName()
                    : (pair.getOwner() instanceof Portfolio p ? p.getName() : "Portfolio");
                itemsByDate.computeIfAbsent(date, k -> new ArrayList<>())
                    .add(new CashflowItem(type.name(), label, signed));
            }
        }

        List<CashflowDay> result = new ArrayList<>(nonZeroTransferByDate.size());
        for (Map.Entry<LocalDate, Double> entry : nonZeroTransferByDate.entrySet()) {
            LocalDate date = entry.getKey();
            List<CashflowItem> dayItems = itemsByDate.getOrDefault(date, List.of());
            result.add(new CashflowDay(date, entry.getValue(), List.copyOf(dayItems)));
        }
        return result;
    }
}
