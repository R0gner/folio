package dev.folio;

import static org.junit.jupiter.api.Assertions.*;

import dev.folio.core.PortfolioClientAdapter;
import dev.folio.core.model.CoreModels.*;
import java.nio.file.Path;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.stream.Collectors;
import name.abuchen.portfolio.model.BuySellEntry;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.Portfolio;
import name.abuchen.portfolio.model.PortfolioTransaction;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.model.SecurityPrice;
import name.abuchen.portfolio.model.TransactionPair;
import name.abuchen.portfolio.money.Money;
import name.abuchen.portfolio.money.Values;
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
        List<TradeItem> all = adapter.computeTrades("sample", client, "all", null, "all", null, null, null).trades();
        assertEquals(all.size(), new HashSet<>(all.stream().map(TradeItem::id).toList()).size());
        List<TradeItem> open = adapter.computeTrades("sample", client, "all", null, "open", null, null, null).trades();
        assertFalse(open.isEmpty());
        assertTrue(open.stream().allMatch(t -> all.stream().anyMatch(a -> a.id().equals(t.id()))));
    }
}
