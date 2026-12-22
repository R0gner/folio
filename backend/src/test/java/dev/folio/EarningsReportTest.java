package dev.folio;

import static org.junit.jupiter.api.Assertions.*;

import dev.folio.core.PortfolioClientAdapter;
import dev.folio.core.model.CoreModels.*;
import java.nio.file.Path;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import name.abuchen.portfolio.model.Account;
import name.abuchen.portfolio.model.AccountTransaction;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.Portfolio;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.model.Transaction;
import name.abuchen.portfolio.money.CurrencyConverter;
import name.abuchen.portfolio.money.CurrencyConverterImpl;
import name.abuchen.portfolio.money.ExchangeRateProviderFactory;
import name.abuchen.portfolio.money.Money;
import name.abuchen.portfolio.money.MutableMoney;
import name.abuchen.portfolio.money.Values;
import name.abuchen.portfolio.snapshot.ClientPerformanceSnapshot;
import name.abuchen.portfolio.snapshot.PerformanceIndex;
import name.abuchen.portfolio.util.Interval;
import org.junit.jupiter.api.Test;

/** Verifies earnings quarters, calendar matrix, counts and per-account breakdown against PP core. */
class EarningsReportTest {

    private static final double CENT = 0.005;

    private static Client loadSample(PortfolioClientAdapter adapter) throws Exception {
        return adapter.load(Path.of(System.getProperty("folio.fixtures.dir", "../fixtures"), "sample.xml"), null);
    }

    @Test
    void sampleDividendsAgreeWithPpCorePerformanceSnapshotAndInternalInvariants() throws Exception {
        PortfolioClientAdapter adapter = new PortfolioClientAdapter();
        Client client = loadSample(adapter);
        LocalDate from = LocalDate.of(2019, 1, 1);
        LocalDate to = LocalDate.of(2024, 12, 31);

        DividendsReport report = adapter.computeDividends("sample", client, "all", from, to, "EUR");

        CurrencyConverter converter = new CurrencyConverterImpl(new ExchangeRateProviderFactory(client), "EUR");
        PerformanceIndex index = PerformanceIndex.forClient(client, converter, Interval.of(from, to), new ArrayList<>());
        ClientPerformanceSnapshot ps = index.getClientPerformanceSnapshot().orElseThrow();

        MutableMoney ppDiv = MutableMoney.of("EUR");
        MutableMoney ppInt = MutableMoney.of("EUR");
        MutableMoney ppTax = MutableMoney.of("EUR");
        int ppCount = 0;
        for (var pair : ps.getEarnings()) {
            if (!(pair.getTransaction() instanceof AccountTransaction tx)) continue;
            LocalDate d = tx.getDateTime().toLocalDate();
            Money gross = converter.convert(d, tx.getGrossValue());
            Money tax = converter.convert(d, tx.getUnitSum(Transaction.Unit.Type.TAX));
            switch (tx.getType()) {
                case DIVIDENDS -> ppDiv.add(gross);
                case INTEREST -> ppInt.add(gross);
                case INTEREST_CHARGE -> ppInt.subtract(gross);
                default -> { continue; }
            }
            ppTax.add(tax);
            ppCount++;
        }

        assertEquals(ppDiv.getAmount() / 100.0, report.totalDividends(), CENT);
        assertEquals(ppInt.getAmount() / 100.0, report.totalInterest(), CENT);
        assertEquals(ppTax.getAmount() / 100.0, report.totalTaxes(), CENT);
        assertEquals(ppCount, report.calendar().grandCount());
        assertEquals(ppCount, report.payments().size());

        // Quarters, years, months, calendar rows, calendar monthTotals and accounts all sum to the same totals.
        assertFalse(report.byQuarter().isEmpty());
        assertEquals(report.totalDividends(),
            report.byQuarter().stream().mapToDouble(QuarterlyEarnings::dividends).sum(), CENT);
        assertEquals(report.totalTaxes(),
            report.byQuarter().stream().mapToDouble(QuarterlyEarnings::taxes).sum(), CENT);
        assertEquals(report.netEarnings(),
            report.byQuarter().stream().mapToDouble(QuarterlyEarnings::net).sum(), CENT);
        assertEquals(ppCount,
            report.byQuarter().stream().mapToInt(QuarterlyEarnings::paymentsCount).sum());

        assertEquals(ppCount,
            report.byMonth().stream().mapToInt(MonthlyEarnings::paymentsCount).sum());
        assertEquals(ppCount,
            report.byYear().stream().mapToInt(YearlyEarnings::paymentsCount).sum());

        EarningsCalendar cal = report.calendar();
        assertEquals(report.byYear().size(), cal.years().size());
        assertEquals(12, cal.monthTotals().size());
        for (int i = 1; i < cal.years().size(); i++) {
            assertTrue(cal.years().get(i - 1).year() > cal.years().get(i).year(), "calendar years newest first");
        }
        assertEquals(cal.grandGross(), cal.years().stream().mapToDouble(EarningsCalendarRow::gross).sum(), CENT);
        assertEquals(cal.grandGross(), cal.monthTotals().stream().mapToDouble(EarningsCalendarCell::gross).sum(), CENT);
        assertEquals(cal.grandNet(), cal.years().stream().mapToDouble(EarningsCalendarRow::net).sum(), CENT);
        assertEquals(cal.grandNet(), cal.monthTotals().stream().mapToDouble(EarningsCalendarCell::net).sum(), CENT);
        assertEquals(cal.grandCount(), cal.monthTotals().stream().mapToInt(EarningsCalendarCell::paymentsCount).sum());

        assertFalse(report.byAccount().isEmpty());
        assertEquals(cal.grandGross(),
            report.byAccount().stream().mapToDouble(AccountEarnings::totalAmount).sum(), CENT);
        assertEquals(cal.grandNet(),
            report.byAccount().stream().mapToDouble(AccountEarnings::netAmount).sum(), CENT);
        assertEquals(ppCount,
            report.byAccount().stream().mapToInt(AccountEarnings::paymentsCount).sum());
    }

    @Test
    void quartersCalendarAndAccountBreakdownHandleInterestChargesAndAccountFilters() {
        Client client = new Client();
        client.setBaseCurrency("EUR");

        Account brokerCash = new Account("Broker Cash");
        brokerCash.setCurrencyCode("EUR");
        client.addAccount(brokerCash);

        Account savings = new Account("Savings");
        savings.setCurrencyCode("EUR");
        client.addAccount(savings);

        Portfolio depot = new Portfolio("Main Depot");
        depot.setReferenceAccount(brokerCash);
        client.addPortfolio(depot);

        Security acme = new Security("Acme Corp", "EUR");
        client.addSecurity(acme);

        // 2024 Q1 (Jan): dividend 100 gross, 25 tax -> 75 net on brokerCash
        addAccountTx(brokerCash, AccountTransaction.Type.DIVIDENDS, LocalDate.of(2024, 1, 15), 75, 25, acme);
        // 2024 Q1 (Mar): dividend 50 gross, 10 tax -> 40 net on brokerCash
        addAccountTx(brokerCash, AccountTransaction.Type.DIVIDENDS, LocalDate.of(2024, 3, 20), 40, 10, acme);
        // 2024 Q2 (Apr): interest 30 gross, 5 tax -> 25 net on savings
        addAccountTx(savings, AccountTransaction.Type.INTEREST, LocalDate.of(2024, 4, 30), 25, 5, null);
        // 2024 Q2 (May): interest charge 10 gross -> -10 interest on savings
        addAccountTx(savings, AccountTransaction.Type.INTEREST_CHARGE, LocalDate.of(2024, 5, 10), 10, 0, null);
        // 2025 Q1 (Jan): dividend 200 gross, 50 tax -> 150 net on brokerCash (same month as 2024-01 for monthTotals)
        addAccountTx(brokerCash, AccountTransaction.Type.DIVIDENDS, LocalDate.of(2025, 1, 15), 150, 50, acme);

        PortfolioClientAdapter adapter = new PortfolioClientAdapter();
        DividendsReport report = adapter.computeDividends(
            "test", client, "all", LocalDate.of(2024, 1, 1), LocalDate.of(2025, 12, 31), "EUR");

        assertEquals(350.0, report.totalDividends(), CENT);
        assertEquals(20.0, report.totalInterest(), CENT);
        assertEquals(90.0, report.totalTaxes(), CENT);
        assertEquals(280.0, report.netEarnings(), CENT);

        // Quarters without a payment are listed with zero, so a chart has an even time axis.
        assertEquals(List.of("2024-Q1", "2024-Q2", "2024-Q3", "2024-Q4", "2025-Q1"),
            report.byQuarter().stream().map(QuarterlyEarnings::yearQuarter).toList());
        assertEquals(0, report.byQuarter().get(2).paymentsCount());
        assertEquals(0.0, report.byQuarter().get(2).net(), CENT);
        assertEquals(13, report.byMonth().size());
        QuarterlyEarnings q1_2024 = report.byQuarter().get(0);
        assertEquals(150.0, q1_2024.dividends(), CENT);
        assertEquals(0.0, q1_2024.interest(), CENT);
        assertEquals(35.0, q1_2024.taxes(), CENT);
        assertEquals(115.0, q1_2024.net(), CENT);
        assertEquals(2, q1_2024.paymentsCount());

        QuarterlyEarnings q2_2024 = report.byQuarter().get(1);
        assertEquals(0.0, q2_2024.dividends(), CENT);
        assertEquals(20.0, q2_2024.interest(), CENT);
        assertEquals(5.0, q2_2024.taxes(), CENT);
        assertEquals(15.0, q2_2024.net(), CENT);
        assertEquals(2, q2_2024.paymentsCount());

        // Calendar: 2025 first, then 2024; January total across years = 100 + 200 = 300, count = 2.
        EarningsCalendar cal = report.calendar();
        assertEquals(List.of(2025, 2024), cal.years().stream().map(EarningsCalendarRow::year).toList());
        EarningsCalendarCell janTotal = cal.monthTotals().get(0);
        assertEquals(1, janTotal.month());
        assertEquals(300.0, janTotal.gross(), CENT);
        assertEquals(225.0, janTotal.net(), CENT);
        assertEquals(2, janTotal.paymentsCount());
        EarningsCalendarCell febTotal = cal.monthTotals().get(1);
        assertEquals(0.0, febTotal.gross(), CENT);
        assertEquals(0, febTotal.paymentsCount());
        assertEquals(370.0, cal.grandGross(), CENT);
        assertEquals(280.0, cal.grandNet(), CENT);
        assertEquals(5, cal.grandCount());

        // Per-account breakdown: brokerCash (350 gross, 85 tax, 265 net, 3 payments) and savings (20 gross, 5 tax, 15 net, 2 payments).
        assertEquals(2, report.byAccount().size());
        AccountEarnings first = report.byAccount().get(0);
        assertEquals(brokerCash.getUUID(), first.accountUuid());
        assertEquals("Broker Cash", first.name());
        assertEquals(350.0, first.dividends(), CENT);
        assertEquals(0.0, first.interest(), CENT);
        assertEquals(350.0, first.totalAmount(), CENT);
        assertEquals(85.0, first.taxes(), CENT);
        assertEquals(265.0, first.netAmount(), CENT);
        assertEquals(3, first.paymentsCount());
        assertEquals(LocalDate.of(2025, 1, 15), first.lastPaymentDate());

        AccountEarnings second = report.byAccount().get(1);
        assertEquals(savings.getUUID(), second.accountUuid());
        assertEquals(0.0, second.dividends(), CENT);
        assertEquals(20.0, second.interest(), CENT);
        assertEquals(20.0, second.totalAmount(), CENT);
        assertEquals(5.0, second.taxes(), CENT);
        assertEquals(15.0, second.netAmount(), CENT);
        assertEquals(2, second.paymentsCount());
        assertEquals(LocalDate.of(2024, 5, 10), second.lastPaymentDate());

        // Filtered by account: accountUuid is still the unwrapped real account UUID.
        DividendsReport filtered = adapter.computeDividends(
            "test", client, savings.getUUID(), LocalDate.of(2024, 1, 1), LocalDate.of(2025, 12, 31), "EUR");
        assertEquals(1, filtered.byAccount().size());
        assertEquals(savings.getUUID(), filtered.byAccount().get(0).accountUuid());
        assertEquals(20.0, filtered.totalInterest(), CENT);

        // Empty range produces empty calendar rows, 12 zero month totals and zero grandCount.
        DividendsReport empty = adapter.computeDividends(
            "test", client, "all", LocalDate.of(2020, 1, 1), LocalDate.of(2020, 12, 31), "EUR");
        assertTrue(empty.byMonth().isEmpty());
        assertTrue(empty.byQuarter().isEmpty());
        assertTrue(empty.byYear().isEmpty());
        assertTrue(empty.calendar().years().isEmpty());
        assertEquals(12, empty.calendar().monthTotals().size());
        assertEquals(0, empty.calendar().grandCount());
        assertTrue(empty.byAccount().isEmpty());
    }

    private static void addAccountTx(Account account, AccountTransaction.Type type, LocalDate date,
                                     double netAmount, double taxAmount, Security security) {
        AccountTransaction tx = new AccountTransaction();
        tx.setType(type);
        tx.setDateTime(LocalDateTime.of(date.getYear(), date.getMonth(), date.getDayOfMonth(), 0, 0));
        tx.setCurrencyCode("EUR");
        tx.setAmount(Values.Amount.factorize(netAmount));
        if (taxAmount > 0) {
            tx.addUnit(new Transaction.Unit(Transaction.Unit.Type.TAX,
                Money.of("EUR", Values.Amount.factorize(taxAmount))));
        }
        if (security != null) {
            tx.setSecurity(security);
        }
        account.addTransaction(tx);
    }
}
