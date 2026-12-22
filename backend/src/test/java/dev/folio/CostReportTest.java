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
import name.abuchen.portfolio.model.BuySellEntry;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.Portfolio;
import name.abuchen.portfolio.model.PortfolioTransaction;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.model.Transaction;
import name.abuchen.portfolio.money.CurrencyConverter;
import name.abuchen.portfolio.money.CurrencyConverterImpl;
import name.abuchen.portfolio.money.ExchangeRateProviderFactory;
import name.abuchen.portfolio.money.Money;
import name.abuchen.portfolio.money.Values;
import name.abuchen.portfolio.snapshot.ClientPerformanceSnapshot;
import name.abuchen.portfolio.snapshot.ClientPerformanceSnapshot.CategoryType;
import name.abuchen.portfolio.snapshot.PerformanceIndex;
import name.abuchen.portfolio.util.Interval;
import org.junit.jupiter.api.Test;

/** Verifies fees and taxes reports (incl. refunds) against direct PP core ClientPerformanceSnapshot calls. */
class CostReportTest {

    private static final double CENT = 0.005;

    private static Client loadSample(PortfolioClientAdapter adapter) throws Exception {
        return adapter.load(Path.of(System.getProperty("folio.fixtures.dir", "../fixtures"), "sample.xml"), null);
    }

    @Test
    void sampleFeesAndTaxesMatchPpCorePerformanceSnapshot() throws Exception {
        PortfolioClientAdapter adapter = new PortfolioClientAdapter();
        Client client = loadSample(adapter);
        LocalDate from = LocalDate.of(2018, 12, 31);
        LocalDate to = LocalDate.of(2024, 12, 31);

        CurrencyConverter converter = new CurrencyConverterImpl(new ExchangeRateProviderFactory(client), "EUR");
        PerformanceIndex index = PerformanceIndex.forClient(client, converter, Interval.of(from, to), new ArrayList<>());
        ClientPerformanceSnapshot ps = index.getClientPerformanceSnapshot().orElseThrow();

        CostReport fees = adapter.computeFees("sample", client, "all", from, to, "EUR");
        CostReport taxes = adapter.computeTaxes("sample", client, "all", from, to, "EUR");

        assertEquals("FEES", fees.kind());
        assertEquals("TAXES", taxes.kind());
        assertEquals(ps.getValue(CategoryType.FEES).getAmount() / 100.0, fees.netTotal(), CENT);
        assertEquals(ps.getValue(CategoryType.TAXES).getAmount() / 100.0, taxes.netTotal(), CENT);
        assertTrue(taxes.netTotal() > 0, "sample.xml has taxes");

        assertEquals(taxes.netTotal(), taxes.byMonth().stream().mapToDouble(MonthlyCost::net).sum(), CENT);
        assertEquals(taxes.netTotal(), taxes.byQuarter().stream().mapToDouble(QuarterlyCost::net).sum(), CENT);
        assertEquals(taxes.netTotal(), taxes.byYear().stream().mapToDouble(YearlyCost::net).sum(), CENT);
        assertEquals(taxes.netTotal(), taxes.calendar().grandNet(), CENT);
        assertEquals(taxes.netTotal(), taxes.calendar().monthTotals().stream().mapToDouble(CostCalendarCell::net).sum(), CENT);
        assertEquals(taxes.netTotal(), taxes.byAccount().stream().mapToDouble(AccountCost::net).sum(), CENT);
    }

    @Test
    void refundsAreSubtractedAndUnitsOnTradesAndDividendsCountLikePpCore() {
        Client client = new Client();
        client.setBaseCurrency("EUR");

        Account cash = new Account("Broker Cash");
        cash.setCurrencyCode("EUR");
        client.addAccount(cash);

        Portfolio depot = new Portfolio("Main Depot");
        depot.setReferenceAccount(cash);
        client.addPortfolio(depot);

        Security acme = new Security("Acme Corp", "EUR");
        client.addSecurity(acme);

        // Initial deposit
        AccountTransaction deposit = new AccountTransaction();
        deposit.setType(AccountTransaction.Type.DEPOSIT);
        deposit.setDateTime(LocalDateTime.of(2024, 1, 2, 0, 0));
        deposit.setCurrencyCode("EUR");
        deposit.setAmount(Values.Amount.factorize(5000));
        cash.addTransaction(deposit);

        // 1. Buy in 2024-01 with 15 EUR fee + 2 EUR tax unit on portfolio transaction
        BuySellEntry buy = new BuySellEntry(depot, cash);
        buy.setType(PortfolioTransaction.Type.BUY);
        buy.setDate(LocalDateTime.of(2024, 1, 10, 0, 0));
        buy.setSecurity(acme);
        buy.setShares(Values.Share.factorize(10));
        buy.setCurrencyCode("EUR");
        buy.setMonetaryAmount(Money.of("EUR", Values.Amount.factorize(1017)));
        buy.getPortfolioTransaction().addUnit(new Transaction.Unit(Transaction.Unit.Type.FEE,
            Money.of("EUR", Values.Amount.factorize(15))));
        buy.getPortfolioTransaction().addUnit(new Transaction.Unit(Transaction.Unit.Type.TAX,
            Money.of("EUR", Values.Amount.factorize(2))));
        buy.insert();

        // 2. Account fee 10 EUR in 2024-02 (no security) + fee refund 4 EUR in 2024-03 (on acme)
        addAccountTx(cash, AccountTransaction.Type.FEES, LocalDate.of(2024, 2, 15), 10, null, 0, 0);
        addAccountTx(cash, AccountTransaction.Type.FEES_REFUND, LocalDate.of(2024, 3, 20), 4, acme, 0, 0);

        // 3. Dividend in 2024-04 with 25 EUR tax unit and 1 EUR fee unit
        addAccountTx(cash, AccountTransaction.Type.DIVIDENDS, LocalDate.of(2024, 4, 15), 74, acme, 1, 25);

        // 4. Standalone account tax 12 EUR in 2024-05 + tax refund 30 EUR in 2025-01 (net negative month!)
        addAccountTx(cash, AccountTransaction.Type.TAXES, LocalDate.of(2024, 5, 10), 12, null, 0, 0);
        addAccountTx(cash, AccountTransaction.Type.TAX_REFUND, LocalDate.of(2025, 1, 15), 30, acme, 0, 0);

        LocalDate from = LocalDate.of(2024, 1, 1);
        LocalDate to = LocalDate.of(2025, 12, 31);

        CurrencyConverter converter = new CurrencyConverterImpl(new ExchangeRateProviderFactory(client), "EUR");
        PerformanceIndex index = PerformanceIndex.forClient(client, converter, Interval.of(from.minusDays(1), to), new ArrayList<>());
        ClientPerformanceSnapshot ps = index.getClientPerformanceSnapshot().orElseThrow();

        PortfolioClientAdapter adapter = new PortfolioClientAdapter();
        CostReport fees = adapter.computeFees("test", client, "all", from, to, "EUR");
        CostReport taxes = adapter.computeTaxes("test", client, "all", from, to, "EUR");

        // Fees: 15 (buy) + 10 (acct fee) + 1 (div fee unit) = 26 paid; 4 refund -> 22 net
        assertEquals(ps.getValue(CategoryType.FEES).getAmount() / 100.0, fees.netTotal(), CENT);
        assertEquals(26.0, fees.totalPaid(), CENT);
        assertEquals(4.0, fees.totalRefunds(), CENT);
        assertEquals(22.0, fees.netTotal(), CENT);
        assertEquals(4, fees.calendar().grandCount());
        assertEquals(List.of("2024-Q1", "2024-Q2"),
            fees.byQuarter().stream().map(QuarterlyCost::yearQuarter).toList());
        assertEquals(21.0, fees.byQuarter().get(0).net(), CENT); // 15 + 10 - 4
        assertEquals(1.0, fees.byQuarter().get(1).net(), CENT);

        // Fees by security: only acme (15 + 1 - 4 = 12 net, 3 entries; the 10 EUR account fee has no security)
        assertEquals(1, fees.bySecurity().size());
        assertEquals(acme.getUUID(), fees.bySecurity().get(0).securityUuid());
        assertEquals(16.0, fees.bySecurity().get(0).paid(), CENT);
        assertEquals(4.0, fees.bySecurity().get(0).refunds(), CENT);
        assertEquals(12.0, fees.bySecurity().get(0).net(), CENT);

        // Fees by account/depot: depot has 15 (buy fee), cash has 10 + 1 - 4 = 7
        assertEquals(2, fees.byAccount().size());
        assertEquals(depot.getUUID(), fees.byAccount().get(0).accountUuid());
        assertEquals("PORTFOLIO", fees.byAccount().get(0).kind());
        assertEquals(15.0, fees.byAccount().get(0).net(), CENT);
        assertEquals(cash.getUUID(), fees.byAccount().get(1).accountUuid());
        assertEquals("ACCOUNT", fees.byAccount().get(1).kind());
        assertEquals(7.0, fees.byAccount().get(1).net(), CENT);

        // Taxes: 2 (buy) + 25 (div) + 12 (acct tax) = 39 paid; 30 refund -> 9 net
        assertEquals(ps.getValue(CategoryType.TAXES).getAmount() / 100.0, taxes.netTotal(), CENT);
        assertEquals(39.0, taxes.totalPaid(), CENT);
        assertEquals(30.0, taxes.totalRefunds(), CENT);
        assertEquals(9.0, taxes.netTotal(), CENT);
        assertEquals(4, taxes.calendar().grandCount());

        // 2025-01 has 0 paid, 30 refund -> -30 net!
        MonthlyCost jan2025 = taxes.byMonth().get(taxes.byMonth().size() - 1);
        assertEquals("2025-01", jan2025.yearMonth());
        assertEquals(0.0, jan2025.paid(), CENT);
        assertEquals(30.0, jan2025.refunds(), CENT);
        assertEquals(-30.0, jan2025.net(), CENT);

        // Calendar monthTotals for January = 2 (2024-01) - 30 (2025-01) = -28
        CostCalendarCell janTotal = taxes.calendar().monthTotals().get(0);
        assertEquals(2.0, janTotal.paid(), CENT);
        assertEquals(30.0, janTotal.refunds(), CENT);
        assertEquals(-28.0, janTotal.net(), CENT);
        assertEquals(2, janTotal.count());

        // Filter by depot matches PP's PortfolioClientFilter (buy fee 15 + dividend fee 1 - fee refund 4 = 12)
        // and maps security-linked cash transactions back to their real account UUID (never a pseudo-account).
        Client filteredClient = dev.folio.core.ClientViews.applyFilter(client, depot.getUUID());
        PerformanceIndex filteredIndex = PerformanceIndex.forClient(
            filteredClient, converter, Interval.of(from.minusDays(1), to), new ArrayList<>());
        ClientPerformanceSnapshot filteredPs = filteredIndex.getClientPerformanceSnapshot().orElseThrow();
        CostReport depotFees = adapter.computeFees("test", client, depot.getUUID(), from, to, "EUR");
        assertEquals(filteredPs.getValue(CategoryType.FEES).getAmount() / 100.0, depotFees.netTotal(), CENT);
        assertEquals(12.0, depotFees.netTotal(), CENT);
        assertTrue(depotFees.byAccount().stream().anyMatch(a -> a.accountUuid().equals(depot.getUUID())));
        assertTrue(depotFees.byAccount().stream().anyMatch(a -> a.accountUuid().equals(cash.getUUID())));
    }

    private static void addAccountTx(Account account, AccountTransaction.Type type, LocalDate date,
                                     double amount, Security security, double feeUnit, double taxUnit) {
        AccountTransaction tx = new AccountTransaction();
        tx.setType(type);
        tx.setDateTime(LocalDateTime.of(date.getYear(), date.getMonth(), date.getDayOfMonth(), 0, 0));
        tx.setCurrencyCode("EUR");
        tx.setAmount(Values.Amount.factorize(amount));
        if (security != null) {
            tx.setSecurity(security);
        }
        if (feeUnit > 0) {
            tx.addUnit(new Transaction.Unit(Transaction.Unit.Type.FEE,
                Money.of("EUR", Values.Amount.factorize(feeUnit))));
        }
        if (taxUnit > 0) {
            tx.addUnit(new Transaction.Unit(Transaction.Unit.Type.TAX,
                Money.of("EUR", Values.Amount.factorize(taxUnit))));
        }
        account.addTransaction(tx);
    }
}
