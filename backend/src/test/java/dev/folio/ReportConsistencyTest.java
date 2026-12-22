package dev.folio;

import static org.junit.jupiter.api.Assertions.*;

import dev.folio.core.PortfolioClientAdapter;
import dev.folio.core.model.CoreModels.*;
import dev.folio.core.report.TradeQuery;
import java.nio.file.Path;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.stream.Collectors;
import name.abuchen.portfolio.model.Account;
import name.abuchen.portfolio.model.AccountTransaction;
import name.abuchen.portfolio.model.BuySellEntry;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.Portfolio;
import name.abuchen.portfolio.model.PortfolioTransaction;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.model.SecurityPrice;
import name.abuchen.portfolio.model.Transaction;
import name.abuchen.portfolio.model.TransactionPair;
import name.abuchen.portfolio.money.CurrencyConverterImpl;
import name.abuchen.portfolio.money.ExchangeRateProviderFactory;
import name.abuchen.portfolio.money.Money;
import name.abuchen.portfolio.money.Values;
import name.abuchen.portfolio.snapshot.ClientPerformanceSnapshot;
import name.abuchen.portfolio.snapshot.ClientPerformanceSnapshot.CategoryType;
import name.abuchen.portfolio.util.Interval;
import org.junit.jupiter.api.Test;

/** Figures that must agree across endpoints and periods (agent-found regressions). */
class ReportConsistencyTest {

    private static Client loadSample(PortfolioClientAdapter adapter) throws Exception {
        return adapter.load(Path.of(System.getProperty("folio.fixtures.dir", "../fixtures"), "sample.xml"), null);
    }

    @Test
    void netTransfersExcludeTheStartDaysFlowsAlreadyInTheStartValue() throws Exception {
        PortfolioClientAdapter adapter = new PortfolioClientAdapter();
        Client client = loadSample(adapter);
        // The default period starts on the first booking (a deposit), so its flow is part of startValue.
        for (LocalDate from : new LocalDate[] {null, LocalDate.of(2018, 12, 1), LocalDate.of(2019, 4, 1)}) {
            PerformanceKpis k = adapter.computePeriodReports("sample", client, "all", from, null, null).performance().kpis();
            assertEquals(k.absoluteGain(), k.endValue() - k.startValue() - k.netTransfers(), 0.02, "from=" + from);
        }
    }

    @Test
    void overviewDividendsAreConvertedIntoTheReportingCurrency() throws Exception {
        PortfolioClientAdapter adapter = new PortfolioClientAdapter();
        Client client = loadSample(adapter);
        LocalDate from = LocalDate.of(2018, 12, 31);
        for (String currency : List.of("EUR", "USD")) {
            OverviewReport overview = adapter.computePeriodReports("sample", client, "all", from, null, currency).overview();
            DividendsReport dividends = adapter.computeDividends("sample", client, "all", from, null, currency);
            assertEquals(dividends.totalDividends(), overview.kpis().dividends(), 0.02, currency);
        }
    }

    @Test
    void holdingsCostBasisCountsABuyOnTheFilesFirstBookingDay() throws Exception {
        PortfolioClientAdapter adapter = new PortfolioClientAdapter();
        Client client = loadSample(adapter);
        Security security = new Security("Early buy", "EUR");
        security.addPrice(new SecurityPrice(LocalDate.of(2026, 11, 30), Values.Quote.factorize(500)));
        client.addSecurity(security);
        Portfolio portfolio = client.getPortfolios().get(0);
        BuySellEntry buy = new BuySellEntry(portfolio, portfolio.getReferenceAccount());
        buy.setType(PortfolioTransaction.Type.BUY);
        buy.setDate(LocalDateTime.of(1999, 6, 15, 0, 0));
        buy.setSecurity(security);
        buy.setShares(Values.Share.factorize(10));
        buy.setCurrencyCode("EUR");
        buy.setMonetaryAmount(Money.of("EUR", Values.Amount.factorize(1000)));
        buy.insert();

        HoldingItem item = adapter.computeHoldings("sample", client, "all", null, null, false).holdings().stream()
            .filter(h -> h.securityUuid().equals(security.getUUID())).findFirst().orElseThrow();
        assertEquals(1000.0, item.costBasis(), 0.001);
        assertEquals(5000.0, item.marketValue(), 0.001);
        assertEquals(4000.0, item.unrealizedGain(), 0.001);
        assertEquals(100.0, item.averagePurchasePrice(), 0.001);
    }

    @Test
    void holdingsAtAPastDayMatchThePerformanceReportOfThatDay() throws Exception {
        PortfolioClientAdapter adapter = new PortfolioClientAdapter();
        Client client = loadSample(adapter);
        Set<Double> totals = new HashSet<>();
        for (LocalDate day : List.of(LocalDate.of(2019, 1, 31), LocalDate.of(2019, 12, 31), LocalDate.of(2021, 6, 30))) {
            HoldingsReport holdings = adapter.computeHoldings("sample", client, "all", day, null, true);
            assertEquals(day, holdings.asOf());
            PerformanceReport performance = adapter.computePeriodReports("sample", client, "all", null, day, null).performance();
            assertEquals(performance.kpis().endValue(), holdings.totalValue(), 0.001, "asOf=" + day);
            totals.add(holdings.totalValue());
            Set<String> booked = client.getAllTransactions().stream().map(TransactionPair::getTransaction)
                .filter(tx -> tx.getSecurity() != null && !tx.getDateTime().toLocalDate().isAfter(day))
                .map(tx -> tx.getSecurity().getUUID()).collect(Collectors.toSet());
            for (HoldingItem item : holdings.holdings()) {
                assertTrue(item.currentPriceDate() == null || !item.currentPriceDate().isAfter(day),
                    item.name() + " is valued with a later quote");
                assertTrue(booked.contains(item.securityUuid()), item.name() + " was not bought yet");
            }
        }
        assertEquals(3, totals.size(), "the days differ");
    }

    @Test
    void tradeIdsAreUniqueAndDoNotDependOnTheStatusFilter() throws Exception {
        PortfolioClientAdapter adapter = new PortfolioClientAdapter();
        Client client = loadSample(adapter);
        List<TradeItem> all = adapter.computeTrades("sample", client, "all", null, new TradeQuery("all", null, null, null)).trades();
        assertEquals(all.size(), new HashSet<>(all.stream().map(TradeItem::id).toList()).size());
        List<TradeItem> open = adapter.computeTrades("sample", client, "all", null, new TradeQuery("open", null, null, null)).trades();
        assertFalse(open.isEmpty());
        assertTrue(open.stream().allMatch(t -> all.stream().anyMatch(a -> a.id().equals(t.id()))));
    }

    @Test
    void everyReportCountsBookingsFromTheDayAfterTheStartLikePp() {
        LocalDate start = LocalDate.of(2024, 12, 31);
        LocalDate end = LocalDate.of(2025, 12, 31);
        Client client = new Client();
        client.setBaseCurrency("EUR");
        Account cash = new Account("Cash");
        cash.setCurrencyCode("EUR");
        client.addAccount(cash);
        Portfolio depot = new Portfolio("Depot");
        depot.setReferenceAccount(cash);
        client.addPortfolio(depot);
        Security security = new Security("Acme", "EUR");
        security.addPrice(new SecurityPrice(start, Values.Quote.factorize(10)));
        client.addSecurity(security);
        // The same bookings on the start day, on the day after it (New Year) and on the last day, in other amounts.
        int factor = 1;
        for (LocalDate day : List.of(start, start.plusDays(1), end)) {
            book(cash, AccountTransaction.Type.DEPOSIT, day, 1000 * factor, null);
            book(cash, AccountTransaction.Type.INTEREST, day, 10 * factor, null);
            AccountTransaction dividend = book(cash, AccountTransaction.Type.DIVIDENDS, day, 20 * factor, security);
            dividend.addUnit(new Transaction.Unit(Transaction.Unit.Type.TAX, Money.of("EUR", Values.Amount.factorize(5 * factor))));
            book(cash, AccountTransaction.Type.FEES, day, 3 * factor, null);
            book(cash, AccountTransaction.Type.TAXES, day, 2 * factor, null);
            BuySellEntry buy = new BuySellEntry(depot, cash);
            buy.setType(PortfolioTransaction.Type.BUY);
            buy.setDate(day.atStartOfDay());
            buy.setSecurity(security);
            buy.setShares(Values.Share.factorize(factor));
            buy.setCurrencyCode("EUR");
            buy.setMonetaryAmount(Money.of("EUR", Values.Amount.factorize(11 * factor)));
            buy.getPortfolioTransaction().addUnit(
                new Transaction.Unit(Transaction.Unit.Type.FEE, Money.of("EUR", Values.Amount.factorize(factor))));
            buy.insert();
            factor *= 10;
        }
        ClientPerformanceSnapshot pp = new ClientPerformanceSnapshot(client,
            new CurrencyConverterImpl(new ExchangeRateProviderFactory(client), "EUR"), Interval.of(start, end));
        double earnings = pp.getValue(CategoryType.EARNINGS).getAmount() / 100.0;
        double fees = pp.getValue(CategoryType.FEES).getAmount() / 100.0;
        double taxes = pp.getValue(CategoryType.TAXES).getAmount() / 100.0;
        assertEquals(110 * 35, earnings, 0.001);
        assertEquals(110 * 4, fees, 0.001);
        assertEquals(110 * 7, taxes, 0.001);

        PortfolioClientAdapter adapter = new PortfolioClientAdapter();
        PerformanceCalculation calculation = adapter.computePerformanceCalculation("t", client, "all", start, end, "EUR");
        assertEquals(earnings, line(calculation, "EARNINGS"), 0.001);
        assertEquals(fees, Math.abs(line(calculation, "FEES")), 0.001);
        assertEquals(taxes, Math.abs(line(calculation, "TAXES")), 0.001);

        DividendsReport earned = adapter.computeDividends("t", client, "all", start, end, "EUR");
        assertEquals(earnings, earned.totalDividends() + earned.totalInterest(), 0.001);
        // Bookings in January and December only; the months between count as zero.
        assertEquals(12, earned.byMonth().size());
        assertEquals(List.of("2025-01", "2025-12"),
            earned.byMonth().stream().filter(m -> m.paymentsCount() > 0).map(MonthlyEarnings::yearMonth).toList());
        assertEquals(List.of(2025), earned.byYear().stream().map(YearlyEarnings::year).toList());
        CostReport feeReport = adapter.computeFees("t", client, "all", start, end, "EUR");
        assertEquals(fees, feeReport.netTotal(), 0.001);
        assertEquals(List.of(2025), feeReport.byYear().stream().map(YearlyCost::year).toList());
        CostReport taxReport = adapter.computeTaxes("t", client, "all", start, end, "EUR");
        assertEquals(taxes, taxReport.netTotal(), 0.001);
        assertEquals(List.of(2025), taxReport.byYear().stream().map(YearlyCost::year).toList());

        OverviewKpis overview = adapter.computePeriodReports("t", client, "all", start, end, "EUR").overview().kpis();
        PerformanceReport performance = adapter.computePeriodReports("t", client, "all", start, end, "EUR").performance();
        assertEquals(earnings, overview.dividends() + overview.interest(), 0.001);
        assertEquals(fees, overview.fees(), 0.001);
        assertEquals(taxes, overview.taxes(), 0.001);
        assertEquals(List.of(start.plusDays(1), end), performance.cashflows().stream().map(CashflowDay::date).toList());
        assertEquals(performance.kpis().netTransfers(),
            performance.cashflows().stream().mapToDouble(CashflowDay::netAmount).sum(), 0.001);
        assertEquals(List.of(2025), adapter.computeMonthlyReturns("t", client, "all", start, end, "EUR").years().stream()
            .map(YearReturns::year).toList());

        assertEquals(Set.of(start.plusDays(1), end),
            adapter.computeInstrumentDetail("t", client, security.getUUID(), "all", start, end, "EUR").orElseThrow()
                .transactions().stream().map(InstrumentTransaction::date).collect(Collectors.toSet()));
        // A list the user limits to a range of days is no report: it includes both days.
        assertEquals(18, adapter.computeTransactions("t", client, "all", start, end, "EUR", null, null, null, 100, 0).totalCount());
    }

    private static double line(PerformanceCalculation calculation, String type) {
        return calculation.lines().stream().filter(l -> l.type().equals(type)).findFirst().orElseThrow().amount();
    }

    private static AccountTransaction book(Account account, AccountTransaction.Type type, LocalDate day, double amount,
                                           Security security) {
        AccountTransaction tx = new AccountTransaction(day.atStartOfDay(), "EUR", Values.Amount.factorize(amount), security, type);
        account.addTransaction(tx);
        return tx;
    }
}
