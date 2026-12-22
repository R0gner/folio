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
import name.abuchen.portfolio.model.SecurityPrice;
import name.abuchen.portfolio.money.CurrencyConverter;
import name.abuchen.portfolio.money.CurrencyConverterImpl;
import name.abuchen.portfolio.money.ExchangeRateProviderFactory;
import name.abuchen.portfolio.money.Money;
import name.abuchen.portfolio.money.Values;
import name.abuchen.portfolio.snapshot.PerformanceIndex;
import name.abuchen.portfolio.snapshot.filter.PortfolioClientFilter;
import name.abuchen.portfolio.util.Interval;
import org.junit.jupiter.api.Test;

/** Verifies account balance and depot value/invested history series against direct PP core calls. */
class AccountHistoryTest {

    private static final double CENT = 0.005;

    private static Client loadSample(PortfolioClientAdapter adapter) throws Exception {
        return adapter.load(Path.of(System.getProperty("folio.fixtures.dir", "../fixtures"), "sample.xml"), null);
    }

    @Test
    void sampleAccountAndDepotSeriesMatchPpCorePerformanceIndex() throws Exception {
        PortfolioClientAdapter adapter = new PortfolioClientAdapter();
        Client client = loadSample(adapter);
        LocalDate from = LocalDate.of(2020, 1, 1);
        LocalDate to = LocalDate.of(2024, 12, 31);

        Account account = client.getAccounts().get(0);
        PerformanceReport accountPerf = adapter.computePeriodReports(
            "sample", client, account.getUUID(), from, to, account.getCurrencyCode()).performance();
        Client filteredAccount = new PortfolioClientFilter(List.of(), List.of(account)).filter(client);
        CurrencyConverter accConv = new CurrencyConverterImpl(
            new ExchangeRateProviderFactory(client), account.getCurrencyCode());
        PerformanceIndex ppAcc = PerformanceIndex.forClient(
            filteredAccount, accConv, Interval.of(from, to), new ArrayList<>());

        assertFalse(accountPerf.series().isEmpty());
        assertEquals(account.getCurrencyCode(), accountPerf.currency());
        long[] accTotals = ppAcc.getTotals();
        assertEquals(accTotals[accTotals.length - 1] / 100.0,
            accountPerf.series().get(accountPerf.series().size() - 1).totalValue(), CENT);

        Portfolio depot = client.getPortfolios().get(0);
        PerformanceReport depotPerf = adapter.computePeriodReports(
            "sample", client, depot.getUUID(), from, to, "EUR").performance();
        Client filteredDepot = new PortfolioClientFilter(depot).filter(client);
        CurrencyConverter depotConv = new CurrencyConverterImpl(
            new ExchangeRateProviderFactory(client), "EUR");
        PerformanceIndex ppDepot = PerformanceIndex.forClient(
            filteredDepot, depotConv, Interval.of(from, to), new ArrayList<>());

        assertFalse(depotPerf.series().isEmpty());
        long[] depotTotals = ppDepot.getTotals();
        long[] depotInvested = ppDepot.calculateAbsoluteInvestedCapital();
        PerformancePoint lastDepot = depotPerf.series().get(depotPerf.series().size() - 1);
        assertEquals(depotTotals[depotTotals.length - 1] / 100.0, lastDepot.totalValue(), CENT);
        assertEquals(depotInvested[depotInvested.length - 1] / 100.0, lastDepot.investedCapital(), CENT);
    }

    @Test
    void foreignCurrencyAccountKeepsOwnCurrencyBalanceAndHandlesNegativeAndEmptyAccounts() {
        Client client = new Client();
        client.setBaseCurrency("EUR");

        Account usdAccount = new Account("USD Cash");
        usdAccount.setCurrencyCode("USD");
        client.addAccount(usdAccount);

        Account emptyAccount = new Account("Empty Cash");
        emptyAccount.setCurrencyCode("EUR");
        client.addAccount(emptyAccount);

        Portfolio depot = new Portfolio("USD Depot");
        depot.setReferenceAccount(usdAccount);
        client.addPortfolio(depot);

        Security stock = new Security("US Tech", "USD");
        stock.addPrice(new SecurityPrice(LocalDate.of(2024, 1, 10), Values.Quote.factorize(100)));
        stock.addPrice(new SecurityPrice(LocalDate.of(2024, 6, 15), Values.Quote.factorize(125)));
        client.addSecurity(stock);

        // Deposit 1000 USD on Jan 5, withdraw 1200 USD on Mar 1 (overdrawn -200 USD)
        AccountTransaction dep = new AccountTransaction();
        dep.setType(AccountTransaction.Type.DEPOSIT);
        dep.setDateTime(LocalDateTime.of(2024, 1, 5, 0, 0));
        dep.setCurrencyCode("USD");
        dep.setAmount(Values.Amount.factorize(1000));
        usdAccount.addTransaction(dep);

        AccountTransaction rem = new AccountTransaction();
        rem.setType(AccountTransaction.Type.REMOVAL);
        rem.setDateTime(LocalDateTime.of(2024, 3, 1, 0, 0));
        rem.setCurrencyCode("USD");
        rem.setAmount(Values.Amount.factorize(1200));
        usdAccount.addTransaction(rem);

        // Buy 5 shares at 100 USD on Jan 10 (500 USD invested -> 625 USD value on Jun 15)
        BuySellEntry buy = new BuySellEntry(depot, usdAccount);
        buy.setType(PortfolioTransaction.Type.BUY);
        buy.setDate(LocalDateTime.of(2024, 1, 10, 0, 0));
        buy.setSecurity(stock);
        buy.setShares(Values.Share.factorize(5));
        buy.setCurrencyCode("USD");
        buy.setMonetaryAmount(Money.of("USD", Values.Amount.factorize(500)));
        buy.insert();

        PortfolioClientAdapter adapter = new PortfolioClientAdapter();
        LocalDate from = LocalDate.of(2024, 1, 1);
        LocalDate to = LocalDate.of(2024, 6, 15);

        // USD account in its own USD currency: +1000 - 500 (buy) - 1200 (removal) = -700 USD
        PerformanceReport usdReport = adapter.computePeriodReports(
            "test", client, usdAccount.getUUID(), from, to, "USD").performance();
        assertEquals("USD", usdReport.currency());
        assertEquals(-700.0, usdReport.series().get(usdReport.series().size() - 1).totalValue(), CENT);
        LedgerReport usdLedger = adapter.computeLedger("test", client, usdAccount.getUUID(), to, "EUR", 50, 0).orElseThrow();
        assertEquals(usdLedger.balance(), usdReport.series().get(usdReport.series().size() - 1).totalValue(), CENT);

        // Depot in USD: 500 invested, 625 value on Jun 15
        PerformanceReport depotReport = adapter.computePeriodReports(
            "test", client, depot.getUUID(), from, to, "USD").performance();
        PerformancePoint lastDepot = depotReport.series().get(depotReport.series().size() - 1);
        assertEquals(625.0, lastDepot.totalValue(), CENT);
        assertEquals(500.0, lastDepot.investedCapital(), CENT);

        // Empty account does not fail
        PerformanceReport emptyReport = adapter.computePeriodReports(
            "test", client, emptyAccount.getUUID(), from, to, "EUR").performance();
        assertNotNull(emptyReport.series());
    }
}
