package dev.folio;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import dev.folio.core.ClientViews;
import dev.folio.core.PortfolioClientAdapter;
import dev.folio.core.PpNumberUtil;
import dev.folio.core.model.CoreModels.SecurityPerformanceItem;
import dev.folio.core.model.CoreModels.SecurityPerformanceReport;
import java.nio.file.Path;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import name.abuchen.portfolio.model.Account;
import name.abuchen.portfolio.model.AccountTransaction;
import name.abuchen.portfolio.model.BuySellEntry;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.CostMethod;
import name.abuchen.portfolio.model.Portfolio;
import name.abuchen.portfolio.model.PortfolioTransaction;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.model.SecurityPrice;
import name.abuchen.portfolio.model.TaxesAndFees;
import name.abuchen.portfolio.model.Transaction;
import name.abuchen.portfolio.money.CurrencyConverter;
import name.abuchen.portfolio.money.Money;
import name.abuchen.portfolio.money.Values;
import name.abuchen.portfolio.snapshot.security.LazySecurityPerformanceRecord;
import name.abuchen.portfolio.snapshot.security.LazySecurityPerformanceSnapshot;
import name.abuchen.portfolio.util.Interval;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/**
 * Verifies {@code GET /api/v1/files/{id}/performance/securities} against direct Portfolio Performance core calls
 * across currencies, filters, cost methods (FIFO vs moving average), and sold positions.
 */
class SecurityPerformanceTest {

    private static final PortfolioClientAdapter ADAPTER = new PortfolioClientAdapter();
    private static final LocalDate FROM = LocalDate.of(2019, 3, 12);
    private static final LocalDate TO = LocalDate.of(2021, 8, 17);
    private static Client sample;

    @TempDir
    Path tempDir;

    @BeforeAll
    static void load() throws Exception {
        sample = ADAPTER.load(Path.of(System.getProperty("folio.fixtures.dir", "../fixtures"), "sample.xml"), null);
    }

    @Test
    void everyFieldMatchesDirectPpCallsAcrossCurrenciesFiltersAndCostMethods() {
        List<String> filters = List.of("all", sample.getPortfolios().get(0).getUUID(), sample.getAccounts().get(0).getUUID());
        for (String filter : filters) {
            for (String currency : List.of("EUR", "USD")) {
                for (String methodName : List.of("fifo", "moving_average")) {
                    CostMethod method = "moving_average".equals(methodName) ? CostMethod.MOVING_AVERAGE : CostMethod.FIFO;
                    SecurityPerformanceReport report =
                        ADAPTER.computeSecurityPerformance("sample", sample, filter, FROM, TO, currency, methodName);
                    assertEquals(methodName, report.costMethod());
                    assertEquals(currency, report.currency());
                    assertEquals(FROM, report.from());
                    assertEquals(TO, report.to());

                    Client view = ClientViews.applyFilter(sample, filter);
                    CurrencyConverter converter = ClientViews.createConverter(sample, currency);
                    Interval interval = Interval.of(FROM, TO);
                    List<LazySecurityPerformanceRecord> ppRecords =
                        LazySecurityPerformanceSnapshot.create(view, converter, interval).getRecords();

                    assertEquals(ppRecords.size(), report.securities().size(), filter + " " + currency + " " + methodName);
                    Map<String, SecurityPerformanceItem> byUuid = new HashMap<>();
                    report.securities().forEach(s -> byUuid.put(s.securityUuid(), s));

                    for (LazySecurityPerformanceRecord rec : ppRecords) {
                        SecurityPerformanceItem actual = byUuid.get(rec.getSecurity().getUUID());
                        assertNotNull(actual, rec.getSecurityName());
                        assertMatchesPp(rec, method, actual, filter + " " + currency + " " + methodName + " " + actual.name());
                    }
                }
            }
        }
    }

    @Test
    void fifoAndMovingAverageDifferOnPartialSaleAndSoldPositionMatchesPp() {
        Client client = buildMultiLotAndSoldClient();
        LocalDate from = LocalDate.of(2023, 1, 1);
        LocalDate to = LocalDate.of(2024, 12, 31);

        SecurityPerformanceReport fifoReport =
            ADAPTER.computeSecurityPerformance("synth", client, "all", from, to, "EUR", "fifo");
        SecurityPerformanceReport avgReport =
            ADAPTER.computeSecurityPerformance("synth", client, "all", from, to, "EUR", "moving_average");

        CurrencyConverter converter = ClientViews.createConverter(client, "EUR");
        Interval interval = Interval.of(from, to);
        var ppRecords = LazySecurityPerformanceSnapshot.create(client, converter, interval).getRecords();
        assertEquals(2, ppRecords.size());

        Map<String, SecurityPerformanceItem> fifoByName = new HashMap<>();
        fifoReport.securities().forEach(s -> fifoByName.put(s.name(), s));
        Map<String, SecurityPerformanceItem> avgByName = new HashMap<>();
        avgReport.securities().forEach(s -> avgByName.put(s.name(), s));

        for (LazySecurityPerformanceRecord rec : ppRecords) {
            assertMatchesPp(rec, CostMethod.FIFO, fifoByName.get(rec.getSecurityName()), "fifo " + rec.getSecurityName());
            assertMatchesPp(rec, CostMethod.MOVING_AVERAGE, avgByName.get(rec.getSecurityName()), "avg " + rec.getSecurityName());
        }

        // Partial sale across two lots at different prices: FIFO and moving average must yield distinct cost basis & realized gain
        SecurityPerformanceItem partialFifo = fifoByName.get("Multi-Lot ETF");
        SecurityPerformanceItem partialAvg = avgByName.get("Multi-Lot ETF");
        assertFalse(partialFifo.closed());
        assertNotEquals(partialFifo.costBasis(), partialAvg.costBasis(), 0.01, "FIFO vs moving average cost basis");
        assertNotEquals(partialFifo.realizedGain(), partialAvg.realizedGain(), 0.01, "FIFO vs moving average realized gain");
        assertNotEquals(partialFifo.unrealizedGain(), partialAvg.unrealizedGain(), 0.01, "FIFO vs moving average unrealized gain");
        assertNotEquals(partialFifo.dividendYieldOnCost(), partialAvg.dividendYieldOnCost(), 1e-6, "FIFO vs moving average div yield");
        assertTrue(partialFifo.dividends() > 0);
        assertEquals(2, partialFifo.dividendPaymentsCount());
        assertEquals(LocalDate.of(2024, 6, 15), partialFifo.lastDividendDate());
        assertTrue(partialFifo.fees() > 0);
        assertTrue(partialFifo.taxes() > 0);
        assertNotNull(partialFifo.dividendYieldOnMarketValue());
        assertNotNull(partialFifo.dividendYieldPerYear());

        // Fully sold position: included with closed=true, shares=0, realizedGain present, cost-based yields null
        SecurityPerformanceItem sold = fifoByName.get("Sold Stock");
        assertTrue(sold.closed());
        assertEquals(0.0, sold.shares(), 1e-8);
        assertEquals(0.0, sold.marketValue(), 0.001);
        assertNull(sold.averagePurchasePrice());
        assertNull(sold.holdingsGainPct());
        assertNull(sold.dividendYieldOnCost());
        assertNull(sold.dividendYieldOnMarketValue());
        assertTrue(sold.realizedGain() > 0);
        assertTrue(sold.totalGain() > 0);
        assertEquals(1, sold.dividendPaymentsCount());
        assertEquals(LocalDate.of(2023, 9, 1), sold.lastDividendDate());
        assertNotNull(sold.dividendYieldPerYear());
    }

    @Test
    void emptyFileAndFuturePeriodReturnEmptyListWithoutErrors() {
        Client empty = new Client();
        SecurityPerformanceReport emptyReport =
            ADAPTER.computeSecurityPerformance("e", empty, "all", null, null, null, null);
        assertEquals("fifo", emptyReport.costMethod());
        assertEquals(List.of(), emptyReport.securities());

        LocalDate today = LocalDate.now();
        SecurityPerformanceReport future = ADAPTER.computeSecurityPerformance(
            "sample", sample, "all", today.plusYears(1), today.plusYears(2), null, "fifo");
        assertNotNull(future.securities());
    }

    @Test
    void restAndMcpEndpointsExposeSameDataAndRejectInvalidCostMethod() throws Exception {
        try (TestApp app = TestApp.start(tempDir)) {
            JsonNode rest = app.get("/api/v1/files/sample/performance/securities?from=2019-03-12&to=2021-08-17&costMethod=moving_average");
            assertEquals("moving_average", rest.get("costMethod").asText());
            assertTrue(rest.get("securities").size() > 0);

            JsonNode mcp = app.tool("folio_list_security_performance",
                "{\"fileId\":\"sample\",\"from\":\"2019-03-12\",\"to\":\"2021-08-17\",\"costMethod\":\"moving_average\"}");
            assertEquals(rest, mcp);

            JsonNode badRest = app.json("GET", "/api/v1/files/sample/performance/securities?costMethod=lifo", null, 400);
            assertTrue(badRest.path("detail").asText().contains("costMethod"));
            assertTrue(app.toolError("folio_list_security_performance", "{\"fileId\":\"sample\",\"costMethod\":\"lifo\"}")
                .contains("costMethod"));
        }
    }

    private static void assertMatchesPp(LazySecurityPerformanceRecord rec, CostMethod method,
                                        SecurityPerformanceItem actual, String label) {
        long scaledShares = rec.getSharesHeld();
        assertEquals(scaledShares == 0L, actual.closed(), label + " closed");
        assertEquals(PpNumberUtil.shares(scaledShares), actual.shares(), 1e-8, label + " shares");

        SecurityPrice price = rec.getLatestSecurityPrice();
        if (price == null || price.getValue() == 0L) {
            assertNull(actual.currentPrice(), label + " price");
            assertNull(actual.currentPriceDate(), label + " priceDate");
        } else {
            assertEquals(PpNumberUtil.quoteValue(price.getValue()), actual.currentPrice(), 1e-6, label + " price");
            assertEquals(price.getDate(), actual.currentPriceDate(), label + " priceDate");
        }

        Money marketValue = rec.getMarketValue();
        Money cost = rec.getCost(method, TaxesAndFees.INCLUDED);
        Money dividends = rec.getSumOfDividends();
        assertEquals(PpNumberUtil.money(marketValue), actual.marketValue(), 0.005, label + " marketValue");
        assertEquals(PpNumberUtil.money(cost), actual.costBasis(), 0.005, label + " costBasis");
        if (scaledShares > 0L) {
            assertEquals(PpNumberUtil.quote(rec.getCostPerSharesHeld(method, TaxesAndFees.INCLUDED)),
                actual.averagePurchasePrice(), 1e-6, label + " avgPrice");
        } else {
            assertNull(actual.averagePurchasePrice(), label + " avgPrice");
        }

        assertEquals(PpNumberUtil.money(rec.getDelta()), actual.totalGain(), 0.005, label + " totalGain");
        assertRate(rec.getDeltaPercent(), actual.totalGainPct(), label + " totalGainPct");
        assertRate(rec.getTrueTimeWeightedRateOfReturn(), actual.ttwror(), label + " ttwror");
        assertRate(rec.getTrueTimeWeightedRateOfReturnAnnualized(), actual.ttwrorAnnualized(), label + " ttwrorAnn");
        assertRate(rec.getIrr(), actual.irr(), label + " irr");

        assertEquals(PpNumberUtil.money(rec.getUnrealizedCapitalGains(method).getCapitalGains()),
            actual.unrealizedGain(), 0.005, label + " unrealizedGain");
        assertEquals(PpNumberUtil.money(rec.getRealizedCapitalGains(method).getCapitalGains()),
            actual.realizedGain(), 0.005, label + " realizedGain");
        assertEquals(PpNumberUtil.money(rec.getCapitalGainsOnHoldings(method)),
            actual.holdingsGain(), 0.005, label + " holdingsGain");
        if (scaledShares > 0L && cost.getAmount() != 0L && price != null && price.getValue() != 0L) {
            assertRate(rec.getCapitalGainsOnHoldingsPercent(method), actual.holdingsGainPct(), label + " holdingsGainPct");
        } else {
            assertNull(actual.holdingsGainPct(), label + " holdingsGainPct");
        }

        assertEquals(PpNumberUtil.money(dividends), actual.dividends(), 0.005, label + " dividends");
        assertEquals(PpNumberUtil.money(rec.getFees()), actual.fees(), 0.005, label + " fees");
        assertEquals(PpNumberUtil.money(rec.getTaxes()), actual.taxes(), 0.005, label + " taxes");

        if (scaledShares > 0L && cost.getAmount() > 0L) {
            assertRate(rec.getTotalRateOfReturnDiv(method), actual.dividendYieldOnCost(), label + " divYieldCost");
        } else {
            assertNull(actual.dividendYieldOnCost(), label + " divYieldCost");
        }
        if (scaledShares > 0L && marketValue.getAmount() > 0L) {
            assertRate((double) dividends.getAmount() / (double) marketValue.getAmount(),
                actual.dividendYieldOnMarketValue(), label + " divYieldMv");
        } else {
            assertNull(actual.dividendYieldOnMarketValue(), label + " divYieldMv");
        }
        if (rec.getDividendEventCount() > 0) {
            assertRate(rec.getRateOfReturnPerYear(), actual.dividendYieldPerYear(), label + " divYieldPerYear");
        } else {
            assertNull(actual.dividendYieldPerYear(), label + " divYieldPerYear");
        }
        assertEquals(rec.getDividendEventCount(), actual.dividendPaymentsCount(), label + " divCount");
        assertEquals(rec.getLastDividendPayment(), actual.lastDividendDate(), label + " lastDivDate");
        assertEquals(rec.getPeriodicity().name(), actual.dividendPeriodicity(), label + " periodicity");
    }

    private static void assertRate(Double expectedRaw, Double actual, String label) {
        Double expected = PpNumberUtil.rate(expectedRaw);
        if (expected == null) {
            assertNull(actual, label);
        } else {
            assertNotNull(actual, label);
            assertEquals(expected, actual, 1e-7, label);
        }
    }

    private static Client buildMultiLotAndSoldClient() {
        Client client = new Client();
        Account account = new Account("Cash");
        account.setCurrencyCode("EUR");
        Portfolio portfolio = new Portfolio("Depot");
        portfolio.setReferenceAccount(account);
        client.addAccount(account);
        client.addPortfolio(portfolio);

        account.addTransaction(new AccountTransaction(
            LocalDateTime.of(2023, 1, 2, 0, 0), "EUR", 50_000_00L, null, AccountTransaction.Type.DEPOSIT));

        Security multiLot = new Security("Multi-Lot ETF", "EUR");
        multiLot.addPrice(new SecurityPrice(LocalDate.of(2023, 1, 10), Values.Quote.factorize(100)));
        multiLot.addPrice(new SecurityPrice(LocalDate.of(2023, 6, 10), Values.Quote.factorize(140)));
        multiLot.addPrice(new SecurityPrice(LocalDate.of(2024, 1, 10), Values.Quote.factorize(160)));
        multiLot.addPrice(new SecurityPrice(LocalDate.of(2024, 12, 30), Values.Quote.factorize(180)));
        client.addSecurity(multiLot);

        // Lot 1: 10 shares @ 100 EUR + 5 EUR fee
        buy(portfolio, account, multiLot, LocalDateTime.of(2023, 1, 10, 0, 0), 10, 1005_00L, 5_00L, 0L);
        // Lot 2: 10 shares @ 140 EUR + 5 EUR fee
        buy(portfolio, account, multiLot, LocalDateTime.of(2023, 6, 10, 0, 0), 10, 1405_00L, 5_00L, 0L);
        // Partial sell: 10 shares @ 160 EUR, 5 EUR fee, 20 EUR tax
        sell(portfolio, account, multiLot, LocalDateTime.of(2024, 1, 10, 0, 0), 10, 1575_00L, 5_00L, 20_00L);
        // Two dividends
        dividend(account, multiLot, LocalDateTime.of(2023, 6, 15, 0, 0), 20, 40_00L, 10_00L);
        dividend(account, multiLot, LocalDateTime.of(2024, 6, 15, 0, 0), 10, 30_00L, 7_50L);

        Security soldStock = new Security("Sold Stock", "EUR");
        soldStock.addPrice(new SecurityPrice(LocalDate.of(2023, 2, 1), Values.Quote.factorize(50)));
        soldStock.addPrice(new SecurityPrice(LocalDate.of(2023, 9, 1), Values.Quote.factorize(60)));
        soldStock.addPrice(new SecurityPrice(LocalDate.of(2024, 3, 1), Values.Quote.factorize(75)));
        client.addSecurity(soldStock);

        buy(portfolio, account, soldStock, LocalDateTime.of(2023, 2, 1, 0, 0), 20, 1002_00L, 2_00L, 0L);
        dividend(account, soldStock, LocalDateTime.of(2023, 9, 1, 0, 0), 20, 25_00L, 5_00L);
        sell(portfolio, account, soldStock, LocalDateTime.of(2024, 3, 1, 0, 0), 20, 1490_00L, 2_00L, 8_00L);

        return client;
    }

    private static void buy(Portfolio portfolio, Account account, Security sec, LocalDateTime at,
                            long wholeShares, long totalAmount, long fee, long tax) {
        BuySellEntry entry = new BuySellEntry(portfolio, account);
        entry.setType(PortfolioTransaction.Type.BUY);
        entry.setDate(at);
        entry.setSecurity(sec);
        entry.setShares(wholeShares * Values.Share.factor());
        entry.setCurrencyCode("EUR");
        entry.setAmount(totalAmount);
        if (fee > 0) entry.getPortfolioTransaction().addUnit(new Transaction.Unit(Transaction.Unit.Type.FEE, Money.of("EUR", fee)));
        if (tax > 0) entry.getPortfolioTransaction().addUnit(new Transaction.Unit(Transaction.Unit.Type.TAX, Money.of("EUR", tax)));
        entry.insert();
    }

    private static void sell(Portfolio portfolio, Account account, Security sec, LocalDateTime at,
                             long wholeShares, long netAmount, long fee, long tax) {
        BuySellEntry entry = new BuySellEntry(portfolio, account);
        entry.setType(PortfolioTransaction.Type.SELL);
        entry.setDate(at);
        entry.setSecurity(sec);
        entry.setShares(wholeShares * Values.Share.factor());
        entry.setCurrencyCode("EUR");
        entry.setAmount(netAmount);
        if (fee > 0) entry.getPortfolioTransaction().addUnit(new Transaction.Unit(Transaction.Unit.Type.FEE, Money.of("EUR", fee)));
        if (tax > 0) entry.getPortfolioTransaction().addUnit(new Transaction.Unit(Transaction.Unit.Type.TAX, Money.of("EUR", tax)));
        entry.insert();
    }

    private static void dividend(Account account, Security sec, LocalDateTime at,
                                 long wholeShares, long netAmount, long tax) {
        AccountTransaction tx = new AccountTransaction(at, "EUR", netAmount, sec, AccountTransaction.Type.DIVIDENDS);
        tx.setShares(wholeShares * Values.Share.factor());
        if (tax > 0) tx.addUnit(new Transaction.Unit(Transaction.Unit.Type.TAX, Money.of("EUR", tax)));
        account.addTransaction(tx);
    }
}
