package dev.folio;

import static org.junit.jupiter.api.Assertions.*;

import dev.folio.core.PortfolioClientAdapter;
import dev.folio.core.model.CoreModels.*;
import dev.folio.core.report.TradeQuery;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import name.abuchen.portfolio.model.Client;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;

class PortfolioCalculationTest {

    private static PortfolioClientAdapter adapter;
    private static Client client;

    @BeforeAll
    static void loadSample() throws Exception {
        adapter = new PortfolioClientAdapter();
        Path sample = Path.of(System.getProperty("folio.fixtures.dir", "../fixtures"), "sample.xml");
        assertTrue(Files.exists(sample), "Fixture sample.xml must exist at " + sample.toAbsolutePath());
        client = adapter.load(sample, null);
        assertNotNull(client);
    }

    @Test
    void computesOverviewAndAllocation() {
        OverviewReport overview = adapter.computePeriodReports("sample", client, "all", null, null, null).overview();
        assertEquals("EUR", overview.currency());
        assertEquals("all", overview.filter());
        assertTrue(overview.kpis().totalValue() > 0, "Total value should be positive");
        assertTrue(overview.kpis().securitiesValue() > 0, "Securities value should be positive");
        assertNotNull(overview.kpis().ttwror(), "TTWROR should be computed");
        assertNotNull(overview.kpis().irr(), "IRR should be computed");
        assertFalse(overview.allocation().slices().isEmpty(), "Allocation slices should be non-empty");
    }

    @Test
    void slicesWithoutAStoredColorTakeThePaletteInTheShownOrder() throws Exception {
        List<AllocationSlice> first = null;
        for (int start = 0; start < 5; start++) {
            Client loaded = adapter.load(Path.of(System.getProperty("folio.fixtures.dir", "../fixtures"), "sample.xml"), null);
            List.copyOf(loaded.getTaxonomies()).forEach(loaded::removeTaxonomy);
            List<AllocationSlice> slices = adapter.computePeriodReports("sample", loaded, "all", null, null, null)
                .overview().allocation().slices();
            assertEquals(List.of("#6366f1", "#10b981", "#f59e0b"), slices.stream().limit(3).map(AllocationSlice::color).toList());
            assertEquals(10, slices.stream().limit(10).map(AllocationSlice::color).distinct().count());
            if (first == null) first = slices;
            assertEquals(first, slices, "the same after every load");
        }
    }

    @Test
    void aCategoryWithoutAColorHasTheSameOneInEveryReport() throws Exception {
        Client loaded = adapter.load(Path.of(System.getProperty("folio.fixtures.dir", "../fixtures"), "sample.xml"), null);
        loaded.getTaxonomies().forEach(t -> t.getAllClassifications().forEach(c -> c.setColor(null)));
        AllocationSummary allocation = adapter.computePeriodReports("sample", loaded, "all", null, null, null).overview().allocation();
        Map<String, String> colors = new HashMap<>();
        adapter.computeTaxonomies("sample", loaded, "all", null, null).taxonomies().stream()
            .filter(t -> t.id().equals(allocation.taxonomyId())).findFirst().orElseThrow().categories()
            .forEach(c -> collectColors(c, colors));

        allocation.slices().forEach(s -> assertEquals(colors.get(s.id()), s.color(), s.name()));
        adapter.computeTaxonomyHistory("sample", loaded, allocation.taxonomyId(), "all", null, null, null).orElseThrow()
            .categories().forEach(c -> assertEquals(colors.get(c.id()), c.color(), c.name()));
    }

    private static void collectColors(TaxonomyCategoryNode node, Map<String, String> colors) {
        colors.put(node.id(), node.color());
        node.children().forEach(c -> collectColors(c, colors));
        List<String> siblings = node.children().stream().map(TaxonomyCategoryNode::color).toList();
        assertEquals(Math.min(10, siblings.size()), Set.copyOf(siblings).size(), "siblings differ: " + siblings);
    }

    @Test
    void ledgerMatchesAccountBalancesAndDepotContent() {
        AccountsSummary accounts = adapter.computeAccounts("sample", client, null, null);
        assertEquals(
            accounts.accounts().stream().mapToDouble(AccountItem::balanceInReportingCurrency).sum(),
            accounts.cashTotal(), 0.01);

        for (AccountItem account : accounts.accounts()) {
            LedgerReport ledger = adapter.computeLedger("sample", client, account.uuid(), null, null, 1000, 0)
                .orElseThrow();
            assertEquals("ACCOUNT", ledger.kind());
            assertEquals(account.balance(), ledger.balance(), 0.01);
            assertTrue(ledger.positions().isEmpty());
            if (!ledger.entries().isEmpty()) {
                // Newest first; the running balance after the newest booking is the current balance.
                assertEquals(account.balance(), ledger.entries().get(0).balance(), 0.01);
                for (int i = 1; i < ledger.entries().size(); i++) {
                    LedgerEntry newer = ledger.entries().get(i - 1);
                    LedgerEntry older = ledger.entries().get(i);
                    assertFalse(newer.dateTime().compareTo(older.dateTime()) < 0);
                    assertEquals(older.balance() + newer.amount(), newer.balance(), 0.01);
                }
            }
        }

        double depotSum = 0.0;
        for (PortfolioItem depot : accounts.portfolios()) {
            LedgerReport ledger = adapter.computeLedger("sample", client, depot.uuid(), null, null, 2, 0)
                .orElseThrow();
            assertEquals("PORTFOLIO", ledger.kind());
            assertEquals(depot.marketValue(), ledger.balance(), 0.01);
            assertEquals(depot.positionsCount(), ledger.positions().size());
            assertEquals(ledger.balance(),
                ledger.positions().stream().mapToDouble(LedgerPosition::marketValue).sum(), 0.05);
            assertTrue(ledger.entries().size() <= 2);
            assertTrue(ledger.totalCount() >= ledger.entries().size());
            depotSum += ledger.balance();
        }
        assertEquals(accounts.securitiesTotal(), depotSum, 0.05);

        assertTrue(adapter.computeLedger("sample", client, "no-such-uuid", null, null, 10, 0).isEmpty());
    }

    @Test
    void computesHoldingsAndSupportsDepotAndAccountFiltering() {
        AccountsSummary accounts = adapter.computeAccounts("sample", client, null, null);
        assertFalse(accounts.portfolios().isEmpty());
        assertFalse(accounts.accounts().isEmpty());

        HoldingsReport allHoldings = adapter.computeHoldings("sample", client, "all", null, null, false);
        assertFalse(allHoldings.holdings().isEmpty());
        assertTrue(allHoldings.totalValue() > 0);
        for (HoldingItem h : allHoldings.holdings()) {
            assertTrue(h.shares() > 0);
            assertTrue(h.marketValue() > 0);
        }

        // Filter by first depot (portfolio)
        String depotUuid = accounts.portfolios().get(0).uuid();
        HoldingsReport depotHoldings = adapter.computeHoldings("sample", client, depotUuid, null, null, false);
        assertEquals(depotUuid, depotHoldings.filter());
        assertFalse(depotHoldings.holdings().isEmpty());
        assertEquals(0.0, depotHoldings.cashValue(), 0.01);
        assertTrue(depotHoldings.totalValue() <= allHoldings.totalValue() + 0.01);

        // Filter by first cash account
        String accountUuid = accounts.accounts().get(0).uuid();
        HoldingsReport accountHoldings = adapter.computeHoldings("sample", client, accountUuid, null, null, false);
        assertEquals(accountUuid, accountHoldings.filter());
        assertTrue(accountHoldings.holdings().isEmpty());
        assertFalse(accountHoldings.cashAccounts().isEmpty());
        accountHoldings.cashAccounts().forEach(c -> assertEquals(accountUuid, c.accountUuid(), "the real account uuid"));
    }

    @Test
    void computesPerformanceTimeseriesAndCurrencyConversion() {
        LocalDate from = LocalDate.of(2019, 1, 1);
        LocalDate to = LocalDate.of(2020, 12, 31);
        PerformanceReport perfEur = adapter.computePeriodReports("sample", client, "all", from, to, "EUR").performance();
        assertEquals("EUR", perfEur.currency());
        assertFalse(perfEur.series().isEmpty());
        assertEquals(from, perfEur.series().get(0).date());
        assertNotNull(perfEur.kpis().ttwror());
        assertNotNull(perfEur.kpis().maxDrawdown());

        PerformanceReport perfUsd = adapter.computePeriodReports("sample", client, "all", from, to, "USD").performance();
        assertEquals("USD", perfUsd.currency());
        assertEquals(perfEur.series().size(), perfUsd.series().size());
    }

    @Test
    void computesInstrumentDetailDividendsTaxonomiesAndTransactions() {
        HoldingsReport holdings = adapter.computeHoldings("sample", client, "all", null, null, false);
        String firstSecUuid = holdings.holdings().get(0).securityUuid();

        InstrumentDetail detail = adapter.computeInstrumentDetail("sample", client, firstSecUuid, "all", null, null, null)
            .orElseThrow();
        assertEquals(firstSecUuid, detail.security().uuid());
        assertTrue(detail.position().shares() > 0);
        assertFalse(detail.transactions().isEmpty());

        DividendsReport dividends = adapter.computeDividends("sample", client, "all", null, null, null);
        assertTrue(dividends.totalDividends() > 0, "Sample portfolio should have dividends");
        assertFalse(dividends.byYear().isEmpty());
        assertFalse(dividends.byMonth().isEmpty());
        assertFalse(dividends.bySecurity().isEmpty());
        assertFalse(dividends.payments().isEmpty());

        TaxonomiesReport taxonomies = adapter.computeTaxonomies("sample", client, "all", null, null);
        assertFalse(taxonomies.taxonomies().isEmpty());
        assertFalse(taxonomies.taxonomies().get(0).categories().isEmpty());

        TransactionsPage allTx = adapter.computeTransactions(
            "sample", client, "all", null, null, null, Set.of(), null, null, 25, 0);
        assertTrue(allTx.totalCount() > 25);
        assertEquals(25, allTx.transactions().size());

        TransactionsPage buyOnly = adapter.computeTransactions(
            "sample", client, "all", null, null, null, Set.of("BUY"), firstSecUuid, null, 100, 0);
        assertTrue(buyOnly.transactions().stream().allMatch(t ->
            "BUY".equals(t.type()) && firstSecUuid.equals(t.securityUuid())));
    }

    @Test
    void depotAndAccountFiltersListTheRealBookingsLikePpDesktop() {
        TransactionsPage all = adapter.computeTransactions(
            "sample", client, "all", null, null, null, Set.of(), null, null, 1000, 0);
        Map<String, TransactionItem> byUuid = new HashMap<>();
        for (TransactionItem tx : all.transactions()) byUuid.put(tx.uuid(), tx);

        AccountsSummary accounts = adapter.computeAccounts("sample", client, null, null);
        List<String> owners = new ArrayList<>();
        accounts.portfolios().forEach(p -> owners.add(p.uuid()));
        accounts.accounts().forEach(a -> owners.add(a.uuid()));
        for (String owner : owners) {
            TransactionsPage filtered = adapter.computeTransactions(
                "sample", client, owner, null, null, null, Set.of(), null, null, 1000, 0);
            assertFalse(filtered.transactions().isEmpty(), owner);
            for (TransactionItem tx : filtered.transactions()) {
                // same booking, type, uuid and accounts as in the unfiltered list: no synthetic rows
                assertEquals(byUuid.get(tx.uuid()), tx);
                assertTrue(owner.equals(tx.portfolioUuid()) || owner.equals(tx.accountUuid())
                    || owner.equals(tx.counterpartyUuid()), tx.toString());
            }

            List<String> paged = new ArrayList<>();
            for (int offset = 0; offset < filtered.totalCount(); offset += 7) {
                adapter.computeTransactions("sample", client, owner, null, null, null, Set.of(), null, null, 7, offset)
                    .transactions().forEach(tx -> paged.add(tx.uuid()));
            }
            assertEquals(filtered.transactions().stream().map(TransactionItem::uuid).toList(), paged);
        }

        for (AccountItem account : accounts.accounts()) {
            LedgerReport ledger = adapter.computeLedger("sample", client, account.uuid(), null, null, 1, 0).orElseThrow();
            TransactionsPage filtered = adapter.computeTransactions(
                "sample", client, account.uuid(), null, null, null, Set.of(), null, null, 1, 0);
            assertEquals(ledger.totalCount(), filtered.totalCount(), "every ledger booking once: " + account.name());
        }
    }

    @Test
    void ledgerAsOfListsTheBookingsUpToThatDay() {
        AccountsSummary accounts = adapter.computeAccounts("sample", client, null, null);
        for (AccountItem account : accounts.accounts()) {
            List<LedgerEntry> entries = adapter.computeLedger("sample", client, account.uuid(), null, null, 1000, 0)
                .orElseThrow().entries();
            if (entries.size() < 2) continue;
            LocalDate asOf = entries.get(entries.size() / 2).date();
            LedgerReport ledger = adapter.computeLedger("sample", client, account.uuid(), asOf, null, 1000, 0)
                .orElseThrow();
            assertTrue(ledger.entries().size() < entries.size());
            assertTrue(ledger.entries().stream().noneMatch(e -> e.date().isAfter(asOf)));
            assertEquals(ledger.balance(), ledger.entries().get(0).balance(), 0.01);
        }
    }

    @Test
    void selectsSmartDefaultOverviewTaxonomy() {
        OverviewReport overview = adapter.computePeriodReports("sample", client, "all", null, null, null).overview();
        assertNotNull(overview.allocation().taxonomyId(), "Should select a taxonomy when present");
        String taxName = overview.allocation().taxonomyName().toLowerCase();
        assertTrue(taxName.contains("asset") || taxName.contains("wertpapierart") || taxName.contains("anlagekategorien")
                || !overview.allocation().slices().isEmpty(),
            "Default taxonomy should prefer Asset/Wertpapierart/Anlagekategorien or highest classified value, got: "
                + overview.allocation().taxonomyName());
        // Verify it actually picked a populated taxonomy (not an empty/unassigned one)
        boolean hasClassifiedSlice = overview.allocation().slices().stream()
            .anyMatch(s -> !"$unassigned$".equals(s.id()) && s.value() > 0);
        assertTrue(hasClassifiedSlice, "Selected overview taxonomy must have classified holdings");
    }

    @Test
    void computesTaxonomyHistoryAndDividendsDateRange() {
        TaxonomiesReport taxonomies = adapter.computeTaxonomies("sample", client, "all", null, null);
        String taxId = taxonomies.taxonomies().get(0).id();
        LocalDate from = LocalDate.of(2019, 1, 1);
        LocalDate to = LocalDate.of(2021, 12, 31);

        TaxonomyHistoryReport history = adapter.computeTaxonomyHistory("sample", client, taxId, "all", from, to, "EUR")
            .orElseThrow();
        assertEquals(taxId, history.taxonomyId());
        assertEquals("EUR", history.currency());
        assertFalse(history.dates().isEmpty());
        assertTrue(history.dates().size() <= 140, "History dates should be downsampled to <= 140 points");
        assertEquals(from, history.dates().get(0));
        assertEquals(to, history.dates().get(history.dates().size() - 1));
        assertFalse(history.categories().isEmpty());
        for (TaxonomyHistoryCategory cat : history.categories()) {
            assertEquals(history.dates().size(), cat.values().size(),
                "Category values must align 1:1 with dates");
        }
        assertTrue(adapter.computeTaxonomyHistory("sample", client, "does-not-exist", "all", from, to, "EUR").isEmpty());

        // Dividends date range filtering
        DividendsReport fullDivs = adapter.computeDividends("sample", client, "all", null, null, "EUR");
        LocalDate divFrom = LocalDate.of(2020, 1, 1);
        LocalDate divTo = LocalDate.of(2020, 12, 31);
        DividendsReport yearDivs = adapter.computeDividends("sample", client, "all", divFrom, divTo, "EUR");
        assertEquals(divFrom, yearDivs.from());
        assertEquals(divTo, yearDivs.to());
        assertTrue(yearDivs.totalDividends() <= fullDivs.totalDividends() + 0.01);
        assertTrue(yearDivs.payments().stream()
            .allMatch(p -> !p.date().isBefore(divFrom) && !p.date().isAfter(divTo)),
            "All dividend payments must fall within [from, to]");
    }

    @Test
    void taxonomyNodesIncludeAssignedPositionsWithMatchingSums() {
        TaxonomiesReport report = adapter.computeTaxonomies("sample", client, "all", null, "EUR");
        assertFalse(report.taxonomies().isEmpty());

        int totalPositionsFound = 0;
        for (TaxonomyTree tree : report.taxonomies()) {
            for (TaxonomyCategoryNode node : tree.categories()) {
                totalPositionsFound += verifyCategoryNodePositions(node);
            }
        }
        assertTrue(totalPositionsFound > 0, "Expected assigned positions across taxonomy nodes");
    }

    private static int verifyCategoryNodePositions(TaxonomyCategoryNode node) {
        double prevVal = Double.MAX_VALUE;
        double directSum = 0.0;
        for (TaxonomyPositionItem pos : node.positions()) {
            assertNotNull(pos.id());
            assertEquals(pos.id(), pos.uuid());
            assertNotNull(pos.name());
            assertTrue("security".equals(pos.type()) || "account".equals(pos.type()),
                "Unexpected position type: " + pos.type());
            assertTrue(pos.marketValue() > 0.0);
            assertTrue(pos.marketValue() <= prevVal + 0.001, "Positions must be sorted descending by marketValue");
            prevVal = pos.marketValue();
            directSum += pos.marketValue();
        }
        double childrenSum = 0.0;
        int count = node.positions().size();
        for (TaxonomyCategoryNode child : node.children()) {
            childrenSum += child.actualValue();
            count += verifyCategoryNodePositions(child);
        }
        assertEquals(directSum + childrenSum, node.actualValue(), 0.05,
            "Category actualValue must equal sum of direct positions + children for " + node.name());
        return count;
    }

    @Test
    void closedPositionReturnsRealizedGainAndReturnPercent() {
        Client synthetic = new Client();
        synthetic.setBaseCurrency("EUR");
        var account = new name.abuchen.portfolio.model.Account("Cash");
        account.setCurrencyCode("EUR");
        var portfolio = new name.abuchen.portfolio.model.Portfolio("Depot");
        portfolio.setReferenceAccount(account);
        synthetic.addAccount(account);
        synthetic.addPortfolio(portfolio);

        var sec = new name.abuchen.portfolio.model.Security("Closed ETF", "EUR");
        sec.addPrice(new name.abuchen.portfolio.model.SecurityPrice(LocalDate.of(2023, 1, 10),
            name.abuchen.portfolio.money.Values.Quote.factorize(100)));
        sec.addPrice(new name.abuchen.portfolio.model.SecurityPrice(LocalDate.of(2023, 6, 10),
            name.abuchen.portfolio.money.Values.Quote.factorize(125)));
        synthetic.addSecurity(sec);

        account.addTransaction(new name.abuchen.portfolio.model.AccountTransaction(
            LocalDate.of(2023, 1, 5).atStartOfDay(), "EUR",
            name.abuchen.portfolio.money.Values.Amount.factorize(1000), null,
            name.abuchen.portfolio.model.AccountTransaction.Type.DEPOSIT));

        var buy = new name.abuchen.portfolio.model.BuySellEntry(portfolio, account);
        buy.setDate(LocalDate.of(2023, 1, 10).atStartOfDay());
        buy.setType(name.abuchen.portfolio.model.PortfolioTransaction.Type.BUY);
        buy.setSecurity(sec);
        buy.setShares(name.abuchen.portfolio.money.Values.Share.factorize(10));
        buy.setMonetaryAmount(name.abuchen.portfolio.money.Money.of("EUR",
            name.abuchen.portfolio.money.Values.Amount.factorize(1000)));
        buy.insert();

        var sell = new name.abuchen.portfolio.model.BuySellEntry(portfolio, account);
        sell.setDate(LocalDate.of(2023, 6, 10).atStartOfDay());
        sell.setType(name.abuchen.portfolio.model.PortfolioTransaction.Type.SELL);
        sell.setSecurity(sec);
        sell.setShares(name.abuchen.portfolio.money.Values.Share.factorize(10));
        sell.setMonetaryAmount(name.abuchen.portfolio.money.Money.of("EUR",
            name.abuchen.portfolio.money.Values.Amount.factorize(1250)));
        sell.insert();

        HoldingsReport openOnly = adapter.computeHoldings("syn", synthetic, "all", LocalDate.of(2023, 12, 31), "EUR", false);
        assertTrue(openOnly.holdings().isEmpty(), "Closed position should be excluded when includeZero=false");

        HoldingsReport withClosed = adapter.computeHoldings("syn", synthetic, "all", LocalDate.of(2023, 12, 31), "EUR", true);
        assertEquals(1, withClosed.holdings().size());
        HoldingItem closed = withClosed.holdings().get(0);
        assertTrue(closed.closed());
        assertEquals(0.0, closed.shares(), 0.0001);
        assertEquals(250.0, closed.realizedGain(), 0.01, "Realized gain must be +250 EUR");
        assertEquals(250.0, closed.totalGain(), 0.01, "Total gain must be +250 EUR");
        assertNotNull(closed.totalGainPct(), "Total gain % must be non-null");
        assertTrue(closed.totalGainPct() > 0.20, "Return % should be ~25%, got: " + closed.totalGainPct());
        assertNotNull(closed.ttwror(), "TTWROR should be computed for closed position");
    }

    @Test
    void sortsTransactionsDeterministicallyBeforePagination() {
        TransactionsPage byAmountDesc = adapter.computeTransactions(
            "sample", client, "all", null, null, "EUR", Set.of(), null, null, null, "amount", "desc", 50, 0);
        assertEquals(50, byAmountDesc.transactions().size());
        for (int i = 1; i < byAmountDesc.transactions().size(); i++) {
            double prev = byAmountDesc.transactions().get(i - 1).amountInReportingCurrency();
            double curr = byAmountDesc.transactions().get(i).amountInReportingCurrency();
            assertTrue(prev >= curr - 0.001, "Expected amount desc: " + prev + " >= " + curr);
        }

        TransactionsPage bySecurityAsc = adapter.computeTransactions(
            "sample", client, "all", null, null, "EUR", Set.of(), null, null, null, "security", "asc", 100, 0);
        assertFalse(bySecurityAsc.transactions().isEmpty());
        boolean sawNull = false;
        String prevName = null;
        for (TransactionItem tx : bySecurityAsc.transactions()) {
            if (tx.securityName() == null) {
                sawNull = true;
            } else {
                assertFalse(sawNull, "Non-null security names must precede null security names in asc sort");
                if (prevName != null) {
                    assertTrue(prevName.compareToIgnoreCase(tx.securityName()) <= 0,
                        "Expected security asc: " + prevName + " <= " + tx.securityName());
                }
                prevName = tx.securityName();
            }
        }
    }

    @Test
    void computesMatchedFifoTradesWithFilteringAndSorting() {
        TradesReport allTrades = adapter.computeTrades("sample", client, "all", "EUR", new TradeQuery("all", null, "profitLoss", "desc"));
        assertTrue(allTrades.summary().totalTrades() > 0, "Sample portfolio should have matched trades");
        assertEquals(allTrades.summary().totalTrades(), allTrades.trades().size());
        assertEquals(
            allTrades.summary().totalTrades(),
            allTrades.summary().openTrades() + allTrades.summary().closedTrades());
        for (int i = 1; i < allTrades.trades().size(); i++) {
            assertTrue(allTrades.trades().get(i - 1).profitLoss() >= allTrades.trades().get(i).profitLoss() - 0.001,
                "Trades should be sorted by profitLoss desc");
        }

        // Filter by status=open
        TradesReport openOnly = adapter.computeTrades("sample", client, "all", "EUR", new TradeQuery("open", null, "entryDate", "asc"));
        assertTrue(openOnly.trades().stream().allMatch(t -> "OPEN".equals(t.status()) && t.exitDate() == null));
        for (int i = 1; i < openOnly.trades().size(); i++) {
            assertFalse(openOnly.trades().get(i).entryDate().isBefore(openOnly.trades().get(i - 1).entryDate()),
                "Trades should be sorted by entryDate asc");
        }

        // Filter by specific security UUID
        String targetSecUuid = allTrades.trades().get(0).securityUuid();
        TradesReport singleSec = adapter.computeTrades("sample", client, "all", "EUR", new TradeQuery("all", targetSecUuid, "entryDate", "desc"));
        assertFalse(singleSec.trades().isEmpty());
        assertTrue(singleSec.trades().stream().allMatch(t -> targetSecUuid.equals(t.securityUuid())));

        // Verify exact closed trade math on synthetic portfolio
        Client synthetic = new Client();
        synthetic.setBaseCurrency("EUR");
        var account = new name.abuchen.portfolio.model.Account("Cash");
        account.setCurrencyCode("EUR");
        var portfolio = new name.abuchen.portfolio.model.Portfolio("Depot");
        portfolio.setReferenceAccount(account);
        synthetic.addAccount(account);
        synthetic.addPortfolio(portfolio);

        var sec = new name.abuchen.portfolio.model.Security("Closed Trade ETF", "EUR");
        sec.addPrice(new name.abuchen.portfolio.model.SecurityPrice(LocalDate.of(2023, 1, 10),
            name.abuchen.portfolio.money.Values.Quote.factorize(100)));
        sec.addPrice(new name.abuchen.portfolio.model.SecurityPrice(LocalDate.of(2023, 6, 10),
            name.abuchen.portfolio.money.Values.Quote.factorize(125)));
        synthetic.addSecurity(sec);

        account.addTransaction(new name.abuchen.portfolio.model.AccountTransaction(
            LocalDate.of(2023, 1, 5).atStartOfDay(), "EUR",
            name.abuchen.portfolio.money.Values.Amount.factorize(1000), null,
            name.abuchen.portfolio.model.AccountTransaction.Type.DEPOSIT));

        var buy = new name.abuchen.portfolio.model.BuySellEntry(portfolio, account);
        buy.setDate(LocalDate.of(2023, 1, 10).atStartOfDay());
        buy.setType(name.abuchen.portfolio.model.PortfolioTransaction.Type.BUY);
        buy.setSecurity(sec);
        buy.setShares(name.abuchen.portfolio.money.Values.Share.factorize(10));
        buy.setMonetaryAmount(name.abuchen.portfolio.money.Money.of("EUR",
            name.abuchen.portfolio.money.Values.Amount.factorize(1000)));
        buy.insert();

        var sell = new name.abuchen.portfolio.model.BuySellEntry(portfolio, account);
        sell.setDate(LocalDate.of(2023, 6, 10).atStartOfDay());
        sell.setType(name.abuchen.portfolio.model.PortfolioTransaction.Type.SELL);
        sell.setSecurity(sec);
        sell.setShares(name.abuchen.portfolio.money.Values.Share.factorize(10));
        sell.setMonetaryAmount(name.abuchen.portfolio.money.Money.of("EUR",
            name.abuchen.portfolio.money.Values.Amount.factorize(1250)));
        sell.insert();

        TradesReport closedReport = adapter.computeTrades("syn", synthetic, "all", "EUR", new TradeQuery("closed", null, "entryDate", "desc"));
        assertEquals(1, closedReport.summary().totalTrades());
        assertEquals(1, closedReport.summary().closedTrades());
        assertEquals(0, closedReport.summary().openTrades());
        assertEquals(1, closedReport.summary().winningTrades());
        assertEquals(1.0, closedReport.summary().winRate(), 0.001);
        assertEquals(250.0, closedReport.summary().totalProfitLoss(), 0.01);

        TradeItem t = closedReport.trades().get(0);
        assertEquals("CLOSED", t.status());
        assertEquals(LocalDate.of(2023, 1, 10), t.entryDate());
        assertEquals(LocalDate.of(2023, 6, 10), t.exitDate());
        assertEquals(1000.0, t.entryValue(), 0.01);
        assertEquals(1250.0, t.exitValue(), 0.01);
        assertEquals(250.0, t.profitLoss(), 0.01);
        assertEquals(0.25, t.returnPct(), 0.001);
        assertTrue(t.holdingPeriodDays() > 140);
    }

    @Test
    void maxPeriodCountsTheFirstDayAndTheSecurityPositionCoversAllTime() {
        // First booking: a buy at 100 on a day that closes at 110. "Max" must keep that day's gain.
        Client synthetic = new Client();
        synthetic.setBaseCurrency("EUR");
        var account = new name.abuchen.portfolio.model.Account("Cash");
        account.setCurrencyCode("EUR");
        var portfolio = new name.abuchen.portfolio.model.Portfolio("Depot");
        portfolio.setReferenceAccount(account);
        synthetic.addAccount(account);
        synthetic.addPortfolio(portfolio);
        var sec = new name.abuchen.portfolio.model.Security("First Day ETF", "EUR");
        sec.addPrice(new name.abuchen.portfolio.model.SecurityPrice(LocalDate.of(2024, 2, 29),
            name.abuchen.portfolio.money.Values.Quote.factorize(110)));
        sec.addPrice(new name.abuchen.portfolio.model.SecurityPrice(LocalDate.of(2026, 12, 1),
            name.abuchen.portfolio.money.Values.Quote.factorize(120)));
        synthetic.addSecurity(sec);
        account.addTransaction(new name.abuchen.portfolio.model.AccountTransaction(
            LocalDate.of(2024, 2, 29).atStartOfDay(), "EUR",
            name.abuchen.portfolio.money.Values.Amount.factorize(1000), null,
            name.abuchen.portfolio.model.AccountTransaction.Type.DEPOSIT));
        bookTrade(portfolio, account, sec, LocalDate.of(2024, 2, 29), name.abuchen.portfolio.model.PortfolioTransaction.Type.BUY, 10, 1000);

        OverviewReport overview = adapter.computePeriodReports("fd", synthetic, portfolio.getUUID(), null, null, "EUR").overview();
        assertEquals(LocalDate.of(2024, 2, 28), overview.from());
        assertEquals(1200.0, overview.kpis().totalValue(), 0.01);
        assertEquals(1000.0, overview.kpis().investedCapital(), 0.01);
        assertEquals(200.0, overview.kpis().absoluteGain(), 0.01);
        assertEquals(200.0, adapter.computePeriodReports("fd", synthetic, "all", null, null, "EUR").performance().kpis().absoluteGain(), 0.01);
        assertEquals(200.0, adapter.computeHoldings("fd", synthetic, "all", null, "EUR", false)
            .holdings().get(0).unrealizedGain(), 0.01);

        // The position block ignores the chart period; the period still selects prices and bookings.
        for (LocalDate from : new LocalDate[] {null, LocalDate.now().minusMonths(1)}) {
            InstrumentDetail detail = adapter.computeInstrumentDetail("fd", synthetic, sec.getUUID(), "all", from, null, "EUR")
                .orElseThrow();
            assertEquals(1000.0, detail.position().costBasis(), 0.01, "from=" + from);
            assertEquals(200.0, detail.position().unrealizedGain(), 0.01, "from=" + from);
            assertEquals(from == null ? 1 : 0, detail.transactions().stream()
                .filter(tx -> "BUY".equals(tx.type())).count(), "from=" + from);
        }
    }

    @Test
    void activeAccountTotalsLeaveRetiredItemsOut() {
        AccountsSummary before = adapter.computeAccounts("sample", client, null, "EUR");
        var old = new name.abuchen.portfolio.model.Account("Old");
        old.setCurrencyCode("EUR");
        old.addTransaction(new name.abuchen.portfolio.model.AccountTransaction(
            LocalDate.of(2024, 1, 2).atStartOfDay(), "EUR",
            name.abuchen.portfolio.money.Values.Amount.factorize(250), null,
            name.abuchen.portfolio.model.AccountTransaction.Type.DEPOSIT));
        old.setRetired(true);
        client.addAccount(old);
        try {
            AccountsSummary after = adapter.computeAccounts("sample", client, null, "EUR");
            assertEquals(before.cashTotal() + 250.0, after.cashTotal(), 0.01);
            assertEquals(before.activeCashTotal(), after.activeCashTotal(), 0.01);
            assertEquals(after.securitiesTotal(), after.activeSecuritiesTotal(), 0.01, "no retired depot holds anything");
        } finally {
            client.removeAccount(old);
        }
    }

    @Test
    void winRateCountsOnlyClosedTradesWithAResult() {
        TradesReport sample = adapter.computeTrades("sample", client, "all", "EUR", new TradeQuery("all", null, "entryDate", "desc"));
        var s = sample.summary();
        int decided = s.winningTrades() + s.losingTrades();
        assertTrue(decided <= s.closedTrades(), "open trades have no result yet");
        if (decided > 0) {
            assertEquals((double) s.winningTrades() / decided, s.winRate(), 1e-6);
        }

        // A break-even closed trade and an open trade in profit: nothing decided, so no win rate.
        Client synthetic = new Client();
        synthetic.setBaseCurrency("EUR");
        var account = new name.abuchen.portfolio.model.Account("Cash");
        account.setCurrencyCode("EUR");
        var portfolio = new name.abuchen.portfolio.model.Portfolio("Depot");
        portfolio.setReferenceAccount(account);
        synthetic.addAccount(account);
        synthetic.addPortfolio(portfolio);
        var sec = new name.abuchen.portfolio.model.Security("Break-even ETF", "EUR");
        sec.addPrice(new name.abuchen.portfolio.model.SecurityPrice(LocalDate.of(2024, 2, 1),
            name.abuchen.portfolio.money.Values.Quote.factorize(10)));
        sec.addPrice(new name.abuchen.portfolio.model.SecurityPrice(LocalDate.of(2025, 9, 1),
            name.abuchen.portfolio.money.Values.Quote.factorize(20)));
        synthetic.addSecurity(sec);
        account.addTransaction(new name.abuchen.portfolio.model.AccountTransaction(
            LocalDate.of(2024, 1, 5).atStartOfDay(), "EUR",
            name.abuchen.portfolio.money.Values.Amount.factorize(5000), null,
            name.abuchen.portfolio.model.AccountTransaction.Type.DEPOSIT));
        bookTrade(portfolio, account, sec, LocalDate.of(2024, 2, 1), name.abuchen.portfolio.model.PortfolioTransaction.Type.BUY, 100, 1000);
        bookTrade(portfolio, account, sec, LocalDate.of(2025, 6, 1), name.abuchen.portfolio.model.PortfolioTransaction.Type.SELL, 100, 1000);
        bookTrade(portfolio, account, sec, LocalDate.of(2025, 7, 1), name.abuchen.portfolio.model.PortfolioTransaction.Type.BUY, 10, 100);

        var summary = adapter.computeTrades("be", synthetic, "all", "EUR", new TradeQuery("all", null, "entryDate", "desc")).summary();
        assertEquals(1, summary.closedTrades());
        assertEquals(1, summary.openTrades());
        assertEquals(0, summary.winningTrades());
        assertEquals(0, summary.losingTrades());
        assertNull(summary.winRate());
    }

    private static void bookTrade(name.abuchen.portfolio.model.Portfolio portfolio, name.abuchen.portfolio.model.Account account,
                                  name.abuchen.portfolio.model.Security sec, LocalDate date,
                                  name.abuchen.portfolio.model.PortfolioTransaction.Type type, long shares, long amount) {
        var entry = new name.abuchen.portfolio.model.BuySellEntry(portfolio, account);
        entry.setDate(date.atStartOfDay());
        entry.setType(type);
        entry.setSecurity(sec);
        entry.setShares(name.abuchen.portfolio.money.Values.Share.factorize(shares));
        entry.setMonetaryAmount(name.abuchen.portfolio.money.Money.of("EUR",
            name.abuchen.portfolio.money.Values.Amount.factorize(amount)));
        entry.insert();
    }

    @Test
    void tradeSortingAlwaysPlacesNullsLastAndPerformanceExposesCashflows() {
        // Test exitDate desc puts closed trades before open (exitDate == null) trades
        TradesReport byExitDesc = adapter.computeTrades("sample", client, "all", "EUR", new TradeQuery("all", null, "exitDate", "desc"));
        boolean sawNullExit = false;
        for (TradeItem item : byExitDesc.trades()) {
            if (item.exitDate() == null) {
                sawNullExit = true;
            } else {
                assertFalse(sawNullExit, "Non-null exitDate must precede null exitDate even in desc sort");
            }
        }

        // Synthetic portfolio with a 0-day trade (null IRR) + a multi-month profitable trade (numeric IRR)
        Client synthetic = new Client();
        synthetic.setBaseCurrency("EUR");
        var account = new name.abuchen.portfolio.model.Account("Main Cash");
        account.setCurrencyCode("EUR");
        var portfolio = new name.abuchen.portfolio.model.Portfolio("Depot");
        portfolio.setReferenceAccount(account);
        synthetic.addAccount(account);
        synthetic.addPortfolio(portfolio);

        var secNormal = new name.abuchen.portfolio.model.Security("Normal ETF", "EUR");
        secNormal.addPrice(new name.abuchen.portfolio.model.SecurityPrice(LocalDate.of(2023, 1, 10),
            name.abuchen.portfolio.money.Values.Quote.factorize(100)));
        secNormal.addPrice(new name.abuchen.portfolio.model.SecurityPrice(LocalDate.of(2023, 6, 10),
            name.abuchen.portfolio.money.Values.Quote.factorize(120)));
        synthetic.addSecurity(secNormal);

        var secSameDay = new name.abuchen.portfolio.model.Security("SameDay ETF", "EUR");
        secSameDay.addPrice(new name.abuchen.portfolio.model.SecurityPrice(LocalDate.of(2023, 3, 15),
            name.abuchen.portfolio.money.Values.Quote.factorize(50)));
        synthetic.addSecurity(secSameDay);

        account.addTransaction(new name.abuchen.portfolio.model.AccountTransaction(
            LocalDate.of(2023, 1, 5).atStartOfDay(), "EUR",
            name.abuchen.portfolio.money.Values.Amount.factorize(2000), null,
            name.abuchen.portfolio.model.AccountTransaction.Type.DEPOSIT));

        var buy1 = new name.abuchen.portfolio.model.BuySellEntry(portfolio, account);
        buy1.setDate(LocalDate.of(2023, 1, 10).atStartOfDay());
        buy1.setType(name.abuchen.portfolio.model.PortfolioTransaction.Type.BUY);
        buy1.setSecurity(secNormal);
        buy1.setShares(name.abuchen.portfolio.money.Values.Share.factorize(10));
        buy1.setMonetaryAmount(name.abuchen.portfolio.money.Money.of("EUR",
            name.abuchen.portfolio.money.Values.Amount.factorize(1000)));
        buy1.insert();

        var sell1 = new name.abuchen.portfolio.model.BuySellEntry(portfolio, account);
        sell1.setDate(LocalDate.of(2023, 6, 10).atStartOfDay());
        sell1.setType(name.abuchen.portfolio.model.PortfolioTransaction.Type.SELL);
        sell1.setSecurity(secNormal);
        sell1.setShares(name.abuchen.portfolio.money.Values.Share.factorize(10));
        sell1.setMonetaryAmount(name.abuchen.portfolio.money.Money.of("EUR",
            name.abuchen.portfolio.money.Values.Amount.factorize(1200)));
        sell1.insert();

        // 0-day buy & sell on same date -> PP yields NaN -> null IRR
        var buy2 = new name.abuchen.portfolio.model.BuySellEntry(portfolio, account);
        buy2.setDate(LocalDate.of(2023, 3, 15).atStartOfDay());
        buy2.setType(name.abuchen.portfolio.model.PortfolioTransaction.Type.BUY);
        buy2.setSecurity(secSameDay);
        buy2.setShares(name.abuchen.portfolio.money.Values.Share.factorize(10));
        buy2.setMonetaryAmount(name.abuchen.portfolio.money.Money.of("EUR",
            name.abuchen.portfolio.money.Values.Amount.factorize(500)));
        buy2.insert();

        var sell2 = new name.abuchen.portfolio.model.BuySellEntry(portfolio, account);
        sell2.setDate(LocalDate.of(2023, 3, 15).atStartOfDay());
        sell2.setType(name.abuchen.portfolio.model.PortfolioTransaction.Type.SELL);
        sell2.setSecurity(secSameDay);
        sell2.setShares(name.abuchen.portfolio.money.Values.Share.factorize(10));
        sell2.setMonetaryAmount(name.abuchen.portfolio.money.Money.of("EUR",
            name.abuchen.portfolio.money.Values.Amount.factorize(510)));
        sell2.insert();

        TradesReport irrDesc = adapter.computeTrades("syn", synthetic, "all", "EUR", new TradeQuery("all", null, "irr", "desc"));
        assertEquals(2, irrDesc.trades().size());
        assertNotNull(irrDesc.trades().get(0).irr(), "Highest numeric IRR must be first in desc sort");
        assertNull(irrDesc.trades().get(1).irr(), "Null IRR must be last in desc sort");

        TradesReport irrAsc = adapter.computeTrades("syn", synthetic, "all", "EUR", new TradeQuery("all", null, "irr", "asc"));
        assertNotNull(irrAsc.trades().get(0).irr(), "Lowest numeric IRR must be first in asc sort");
        assertNull(irrAsc.trades().get(1).irr(), "Null IRR must be last in asc sort");

        // Performance cashflows on synthetic + sample
        PerformanceReport synPerf = adapter.computePeriodReports(
            "syn", synthetic, "all", LocalDate.of(2023, 1, 1), LocalDate.of(2023, 12, 31), "EUR").performance();
        assertEquals(1, synPerf.cashflows().size());
        CashflowDay cf = synPerf.cashflows().get(0);
        assertEquals(LocalDate.of(2023, 1, 5), cf.date());
        assertEquals(2000.0, cf.netAmount(), 0.01);
        assertEquals(1, cf.items().size());
        assertEquals("DEPOSIT", cf.items().get(0).type());
        assertEquals("Main Cash", cf.items().get(0).label());

        PerformanceReport samplePerf = adapter.computePeriodReports("sample", client, "all", null, null, "EUR").performance();
        assertFalse(samplePerf.cashflows().isEmpty(), "Sample portfolio should have non-zero cashflow days");
        assertTrue(samplePerf.cashflows().stream().allMatch(c -> Math.abs(c.netAmount()) > 0.0));
    }
}
