package dev.folio.core.report;

import static dev.folio.core.CoreStrings.blankToNull;
import static dev.folio.core.PpNumberUtil.round2;

import dev.folio.core.ClientViews;
import dev.folio.core.PpNumberUtil;
import dev.folio.core.model.CoreModels.CashHoldingItem;
import dev.folio.core.model.CoreModels.HoldingItem;
import dev.folio.core.model.CoreModels.HoldingsReport;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.CostMethod;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.model.SecurityPrice;
import name.abuchen.portfolio.model.TaxesAndFees;
import name.abuchen.portfolio.money.Money;
import name.abuchen.portfolio.money.Quote;
import name.abuchen.portfolio.snapshot.AccountSnapshot;
import name.abuchen.portfolio.snapshot.ClientSnapshot;
import name.abuchen.portfolio.snapshot.PortfolioSnapshot;
import name.abuchen.portfolio.snapshot.SecurityPosition;
import name.abuchen.portfolio.snapshot.filter.ReadOnlyAccount;
import name.abuchen.portfolio.snapshot.security.LazySecurityPerformanceRecord;
import name.abuchen.portfolio.snapshot.security.LazySecurityPerformanceSnapshot;
import name.abuchen.portfolio.util.Interval;

/** Security positions (FIFO cost basis, gains, TTWROR, IRR) and cash balances as of a date. */
public final class HoldingsReports {

    private HoldingsReports() {}

    public static HoldingsReport holdings(String fileId, Client rawClient, String filter,
                                          LocalDate asOf, String requestedCurrency, boolean includeZero) {
        ReportScope scope = ReportScope.of(fileId, rawClient, filter, requestedCurrency);
        Client client = scope.client();
        LocalDate date = asOf != null ? asOf : LocalDate.now();

        ClientSnapshot snapshot = ClientSnapshot.create(client, scope.converter(), date);
        double totalValue = PpNumberUtil.money(snapshot.getMonetaryAssets());
        double securitiesValue = PpNumberUtil.money(snapshot.getJointPortfolio().getValue());
        double cashValue = ReportSupport.cashValue(snapshot);

        // PP's interval start is the valuation day before the interval, so start the day before the first
        // booking: otherwise bookings of that day become the start value (cost = market value).
        Interval fullInterval = Interval.of(ClientViews.earliestTransactionDate(client).minusDays(1), date);
        LazySecurityPerformanceSnapshot secPerf =
            LazySecurityPerformanceSnapshot.create(client, scope.converter(), fullInterval);

        // PP's consistency check flags a depot whose shares of a security went negative (sold more than held);
        // such a position stays in the list (PP values it too) and is marked instead of silently dropping out.
        Set<String> negativeInDepot = new HashSet<>();
        for (PortfolioSnapshot ps : snapshot.getPortfolios()) {
            for (SecurityPosition pos : ps.getPositions()) {
                if (pos.getShares() < 0L) negativeInDepot.add(pos.getSecurity().getUUID());
            }
        }

        List<HoldingItem> holdings = new ArrayList<>();
        for (LazySecurityPerformanceRecord rec : secPerf.getRecords()) {
            long scaledShares = rec.getSharesHeld();
            Security sec = rec.getSecurity();
            boolean negativeShares = negativeInDepot.contains(sec.getUUID());
            if (!includeZero && scaledShares == 0L && !negativeShares) {
                continue;
            }
            double shares = PpNumberUtil.shares(scaledShares);
            SecurityPrice latestPrice = ReportSupport.quoteOrNull(rec.getLatestSecurityPrice());
            Double currentPrice = latestPrice != null ? PpNumberUtil.quoteValue(latestPrice.getValue()) : null;
            LocalDate priceDate = latestPrice != null ? latestPrice.getDate() : null;

            double marketValue = PpNumberUtil.money(rec.getMarketValue());
            Money costMoney = rec.getCost(CostMethod.FIFO, TaxesAndFees.INCLUDED);
            double costBasis = PpNumberUtil.money(costMoney);
            Quote avgPriceQuote = scaledShares > 0L
                ? rec.getCostPerSharesHeld(CostMethod.FIFO, TaxesAndFees.INCLUDED)
                : null;
            double avgPrice = PpNumberUtil.quote(avgPriceQuote);
            double unrealizedGain = PpNumberUtil.money(rec.getCapitalGainsOnHoldings(CostMethod.FIFO));
            // Without a quote PP values the position from its bookings: no gain percentage to show.
            Double unrealizedGainPct = costBasis != 0.0 && latestPrice != null
                ? PpNumberUtil.rate(rec.getCapitalGainsOnHoldingsPercent(CostMethod.FIFO))
                : null;
            double realizedGain = PpNumberUtil.money(rec.getRealizedCapitalGains(CostMethod.FIFO).getCapitalGains());
            double totalGain = PpNumberUtil.money(rec.getDelta());
            Double ttwror = PpNumberUtil.rate(rec.getTrueTimeWeightedRateOfReturn());
            Double irr = PpNumberUtil.rate(rec.getIrr());
            Double deltaPct = PpNumberUtil.rate(rec.getDeltaPercent());
            Double totalGainPct = deltaPct != null ? deltaPct : ttwror;
            boolean closed = scaledShares == 0L;
            double dividendsTotal = PpNumberUtil.money(rec.getSumOfDividends());

            holdings.add(new HoldingItem(
                sec.getUUID(),
                sec.getName(),
                blankToNull(sec.getIsin()),
                blankToNull(sec.getWkn()),
                blankToNull(sec.getTickerSymbol()),
                sec.getCurrencyCode(),
                shares,
                currentPrice,
                priceDate,
                round2(marketValue),
                round2(costBasis),
                avgPrice,
                round2(unrealizedGain),
                unrealizedGainPct,
                round2(realizedGain),
                round2(totalGain),
                totalGainPct,
                ttwror,
                irr,
                closed,
                ReportSupport.share(marketValue, totalValue),
                round2(dividendsTotal),
                sec.isRetired(),
                negativeShares
            ));
        }
        holdings.sort(Comparator.comparing(HoldingItem::closed)
            .thenComparing(Comparator.comparingDouble(HoldingItem::marketValue).reversed())
            .thenComparing(Comparator.comparingDouble((HoldingItem h) -> Math.abs(h.totalGain())).reversed()));

        List<CashHoldingItem> cashAccounts = new ArrayList<>();
        for (AccountSnapshot as : snapshot.getAccounts()) {
            double nativeBal = PpNumberUtil.money(as.getUnconvertedFunds());
            double reportingBal = PpNumberUtil.money(as.getFunds());
            if (!includeZero && Math.abs(nativeBal) < 0.005 && Math.abs(reportingBal) < 0.005) {
                continue;
            }
            cashAccounts.add(new CashHoldingItem(
                // a filtered client wraps accounts in read-only copies with fresh uuids
                ReadOnlyAccount.unwrap(as.getAccount()).getUUID(),
                as.getAccount().getName(),
                as.getAccount().getCurrencyCode(),
                round2(nativeBal),
                round2(reportingBal),
                ReportSupport.share(reportingBal, totalValue)
            ));
        }

        return new HoldingsReport(
            fileId,
            scope.filter(),
            scope.currency(),
            date,
            round2(totalValue),
            round2(securitiesValue),
            round2(cashValue),
            ReportSupport.share(cashValue, totalValue),
            holdings,
            cashAccounts
        );
    }
}
