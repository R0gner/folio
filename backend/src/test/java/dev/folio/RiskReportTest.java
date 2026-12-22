package dev.folio;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import dev.folio.core.ClientViews;
import dev.folio.core.PortfolioClientAdapter;
import dev.folio.core.model.CoreModels.InstrumentDetail;
import dev.folio.core.model.CoreModels.RiskFigures;
import dev.folio.core.model.CoreModels.RiskReport;
import dev.folio.core.model.CoreModels.RiskSpan;
import dev.folio.core.model.CoreModels.SecurityRisk;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import name.abuchen.portfolio.math.Risk;
import name.abuchen.portfolio.model.Account;
import name.abuchen.portfolio.model.AccountTransaction;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.ClientProperties;
import name.abuchen.portfolio.model.Portfolio;
import name.abuchen.portfolio.model.PortfolioTransaction;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.model.SecurityPrice;
import name.abuchen.portfolio.money.Values;
import name.abuchen.portfolio.snapshot.PerformanceIndex;
import name.abuchen.portfolio.snapshot.security.LazySecurityPerformanceSnapshot;
import name.abuchen.portfolio.util.Interval;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

/** The risk report against direct Portfolio Performance core calls, written like the widgets of PP's dashboard. */
class RiskReportTest {

    private static final PortfolioClientAdapter ADAPTER = new PortfolioClientAdapter();
    private static final double EXACT = 1e-7;

    @TempDir
    Path tempDir;

    @ParameterizedTest
    @ValueSource(strings = {"sample", "edge-basic", "retired", "oversell", "plans", "multi-currency", "negative-cash"})
    void everyFigureIsTheOneOfPpsWidget(String file) throws Exception {
        Client client = load(file);
        new ClientProperties(client).setRiskFreeRateOfReturn(0.02);
        LocalDate first = ClientViews.earliestTransactionDate(client);
        List<String> filters = List.of("all", client.getPortfolios().get(0).getUUID(), client.getAccounts().get(0).getUUID());
        for (String filter : filters) {
            for (String currency : List.of("EUR", "USD")) {
                for (Interval interval : List.of(Interval.of(first.minusDays(40), first.plusYears(2)),
                        Interval.of(first.plusMonths(3), first.plusMonths(9)))) {
                    RiskReport report = ADAPTER.computeRisk(file, client, filter, interval.getStart(), interval.getEnd(), currency);
                    PerformanceIndex index = PerformanceIndex.forClient(ClientViews.applyFilter(client, filter),
                        ClientViews.createConverter(client, currency), interval, new ArrayList<>());
                    if (index.getFirstDataPoint().isPresent()) {
                        assertLikePp(index, report, file + " " + filter + " " + currency + " " + interval);
                    } else {
                        assertEquals(List.of(), report.series());
                    }
                }
            }
        }
    }

    private static void assertLikePp(PerformanceIndex index, RiskReport report, String where) {
        RiskFigures figures = report.figures();
        Risk.Drawdown drawdown = index.getDrawdown();
        assertEquals(List.of(index.getDates()), report.series().stream().map(p -> p.date()).toList(), where);
        double[] series = drawdown.getMaxDrawdownSerie();
        for (int i = 0; i < series.length; i++) assertEquals(series[i], report.series().get(i).drawdown(), EXACT, where);

        assertEquals(-drawdown.getMaxDrawdown(), figures.maxDrawdown(), EXACT, where);
        if (drawdown.getMaxDrawdown() > 0) {
            assertEquals(drawdown.getIntervalOfMaxDrawdown().getStart(), figures.maxDrawdownHigh(), where);
            assertEquals(drawdown.getIntervalOfMaxDrawdown().getEnd(), figures.maxDrawdownLow(), where);
            assertSpan(drawdown.getMaxDrawdownDuration(), figures.longestDrawdown(), where);
            assertSpan(drawdown.getLongestRecoveryTime(), figures.longestRecovery(), where);
        } else {
            assertNull(figures.longestDrawdown(), where);
        }

        double[] accumulated = index.getAccumulatedPercentage();
        int high = 0;
        for (int i = 0; i < accumulated.length; i++) if (accumulated[i] > accumulated[high]) high = i;
        if (accumulated[high] > 0) {
            double peak = 1 + accumulated[high];
            assertEquals(-(peak - (1 + accumulated[accumulated.length - 1])) / peak, figures.currentDrawdown(), EXACT, where);
            assertEquals(index.getDates()[high], figures.lastHigh(), where);
            assertEquals(accumulated[high], figures.lastHighReturn(), EXACT, where);
        }

        long highestValue = 0;
        LocalDate highestValueDate = index.getDates()[0];
        for (int i = 0; i < index.getTotals().length; i++) {
            if (index.getTotals()[i] > highestValue) {
                highestValue = index.getTotals()[i];
                highestValueDate = index.getDates()[i];
            }
        }
        if (highestValue > 0) {
            assertEquals(highestValue / 100.0, figures.highestValue(), 0.001, where);
            assertEquals(highestValueDate, figures.highestValueDate(), where);
            long last = index.getTotals()[index.getTotals().length - 1];
            assertEquals((last - highestValue) / (double) highestValue, figures.belowHighestValue(), EXACT, where);
        } else {
            assertNull(figures.belowHighestValue(), where);
        }

        Risk.Volatility volatility = index.getVolatility();
        if (volatility.getCount() > 1) {
            assertFigure(volatility.getStandardDeviation(), figures.volatility(), where);
            assertFigure(volatility.getAnnualizedStandardDeviation(), figures.volatilityAnnualized(), where);
            assertFigure(Double.isFinite(volatility.getStandardDeviation()) ? volatility.getSemiDeviation() : Double.NaN,
                figures.semiVolatility(), where);
            assertFigure((index.getPerformanceIRR() - 0.02) / volatility.getAnnualizedStandardDeviation(),
                figures.sharpeRatio(), where);
        }
        assertEquals(0.02, figures.riskFreeRate(), EXACT, "read from the file, also with a filter");
    }

    /** PP shows NaN or infinity where a figure is undefined, e.g. the volatility of a negative total value. */
    private static void assertFigure(double expected, Double actual, String where) {
        if (Double.isFinite(expected)) assertEquals(expected, actual, EXACT, where);
        else assertNull(actual, where);
    }

    private static void assertSpan(Interval expected, RiskSpan actual, String where) {
        assertEquals(expected, Interval.of(actual.from(), actual.to()), where);
        assertEquals(expected.getDays(), actual.days(), where);
    }

    @Test
    void theDatesTellTheStoryOfALoss() {
        Client client = holding(100, 110, 88, 99, 120, 120, 120, 108, 108, 108);
        RiskReport report = risk(client, MONDAY.plusDays(9));
        RiskFigures f = report.figures();
        assertEquals(-0.2, f.maxDrawdown(), EXACT);
        assertEquals(MONDAY.plusDays(1), f.maxDrawdownHigh());
        assertEquals(MONDAY.plusDays(2), f.maxDrawdownLow());
        assertEquals(MONDAY.plusDays(4), f.maxDrawdownRecovered());
        assertEquals(-0.1, f.currentDrawdown(), EXACT);
        assertEquals(MONDAY.plusDays(4), f.lastHigh());
        assertEquals(0.2, f.lastHighReturn(), EXACT);
        assertEquals(new RiskSpan(MONDAY.plusDays(4), MONDAY.plusDays(9), 5, true), f.longestDrawdown());
        assertEquals(new RiskSpan(MONDAY.plusDays(2), MONDAY.plusDays(4), 2, false), f.longestRecovery());
        assertEquals(120, f.highestValue(), 0.001);
        assertEquals(MONDAY.plusDays(4), f.highestValueDate());
        assertEquals(0, f.riskFreeRate(), "the file sets none");

        assertNull(risk(client, MONDAY.plusDays(3)).figures().maxDrawdownRecovered(), "not back at the high yet");
    }

    /** PP's widget shows 0 % here, although its own drawdown chart ends below zero. */
    @Test
    void aPortfolioThatOnlyLostIsBelowItsFirstDay() {
        RiskFigures f = risk(holding(100, 90, 80), MONDAY.plusDays(2)).figures();
        assertEquals(-0.2, f.currentDrawdown(), EXACT);
        assertEquals(MONDAY, f.lastHigh());
        assertEquals(new RiskSpan(MONDAY, MONDAY.plusDays(2), 2, true), f.longestDrawdown());
    }

    @Test
    void aPeriodTooShortToMeasureHasNoVolatility() {
        RiskFigures f = risk(holding(100, 90), MONDAY.plusDays(1)).figures();
        assertEquals(-0.1, f.maxDrawdown(), EXACT);
        assertNull(f.volatility());
        assertNull(f.volatilityAnnualized());
        assertNull(f.semiVolatility());
        assertNull(f.sharpeRatio());
        assertNotNull(risk(holding(100, 100.1, 100.05), MONDAY.plusDays(2)).figures().sharpeRatio());
    }

    @Test
    void aConstantValueHasNoDrawdownAndNoSharpeRatio() {
        Client client = new Client();
        Account account = new Account("Cash");
        account.setCurrencyCode("EUR");
        account.addTransaction(new AccountTransaction(MONDAY.atStartOfDay(), "EUR", Values.Amount.factorize(100), null,
            AccountTransaction.Type.DEPOSIT));
        client.addAccount(account);
        RiskFigures f = risk(client, MONDAY.plusDays(30)).figures();
        assertEquals(0, f.maxDrawdown());
        assertNull(f.maxDrawdownLow());
        assertNull(f.longestDrawdown());
        assertNull(f.longestRecovery());
        assertEquals(0, f.volatility());
        assertNull(f.sharpeRatio(), "nothing to divide by");
    }

    @Test
    void aFileWithoutBookingsAndAFuturePeriodAreEmptyNotErrors() throws Exception {
        RiskReport empty = ADAPTER.computeRisk("e", new Client(), "all", null, null, null);
        assertTrue(empty.series().isEmpty());
        assertNull(empty.figures().maxDrawdown());
        LocalDate today = LocalDate.now();
        ADAPTER.computeRisk("sample", load("sample"), "all", today.plusYears(1), today.plusYears(2), null);
        assertFalse(ADAPTER.computeRisk("sample", load("sample"), "all", null, null, null).series().isEmpty());
    }

    private static final LocalDate MONDAY = LocalDate.of(2024, 1, 8);

    @ParameterizedTest
    @ValueSource(strings = {"sample", "edge-basic", "retired", "oversell", "multi-currency"})
    void everySecurityHasTheFiguresOfPpsColumns(String file) throws Exception {
        Client client = load(file);
        LocalDate first = ClientViews.earliestTransactionDate(client);
        int compared = 0;
        for (String filter : List.of("all", client.getPortfolios().get(0).getUUID())) {
            for (Interval interval : List.of(Interval.of(first.minusDays(40), first.plusYears(2)),
                    Interval.of(first.plusMonths(3), first.plusMonths(9)))) {
                Client view = ClientViews.applyFilter(client, filter);
                var converter = ClientViews.createConverter(client, "USD");
                var records = LazySecurityPerformanceSnapshot.create(view, converter, interval);
                for (Security security : client.getSecurities()) {
                    SecurityRisk risk = detail(client, security, filter, interval, "USD").risk();
                    String where = file + " " + security.getName() + " " + filter + " " + interval;
                    PerformanceIndex index = PerformanceIndex.forInvestment(view, converter, security, interval, new ArrayList<>());
                    if (index.getFirstDataPoint().isEmpty()) {
                        assertNull(risk, where);
                        continue;
                    }
                    if (risk == null) {
                        assertTrue(security.getPrices().stream().noneMatch(p -> !p.getDate().isAfter(interval.getEnd()) && p.getValue() != 0), where);
                        continue;
                    }
                    var record = records.getRecord(security).orElseThrow();
                    Risk.Drawdown drawdown = record.getDrawdown();
                    assertEquals(-drawdown.getMaxDrawdown(), risk.maxDrawdown(), EXACT, where);
                    if (drawdown.getMaxDrawdown() > 0) {
                        assertEquals(drawdown.getIntervalOfMaxDrawdown(), Interval.of(risk.maxDrawdownHigh(), risk.maxDrawdownLow()), where);
                        assertSpan(drawdown.getMaxDrawdownDuration(), risk.longestDrawdown(), where);
                        double[] series = drawdown.getMaxDrawdownSerie();
                        assertEquals(index.getDates().length, series.length, where);
                        if (risk.maxDrawdownRecovered() != null) {
                            assertEquals(0, series[Arrays.asList(index.getDates()).indexOf(risk.maxDrawdownRecovered())], EXACT, where);
                        }
                    }
                    if (record.getVolatility().getCount() > 1) {
                        assertFigure(record.getVolatility().getStandardDeviation(), risk.volatility(), where);
                        assertFigure(record.getVolatility().getAnnualizedStandardDeviation(), risk.volatilityAnnualized(), where);
                        if (risk.volatility() != null) {
                            assertFigure(record.getVolatility().getSemiDeviation(), risk.semiVolatility(), where);
                        }
                    }
                    compared++;
                }
            }
        }
        assertTrue(compared > 0);
    }

    @Test
    void aSecurityHasNoRiskWhileItIsNotHeld() {
        Client client = holding(100, 110, 88, 99, 120, 120, 120, 108, 108, 108);
        Account account = new Account("Cash");
        account.setCurrencyCode("EUR");
        client.addAccount(account);
        client.getPortfolios().get(0).setReferenceAccount(account);
        Security held = client.getSecurities().get(0);
        Interval week = Interval.of(MONDAY.minusDays(1), MONDAY.plusDays(9));
        SecurityRisk risk = detail(client, held, "all", week, "EUR").risk();
        assertEquals(-0.2, risk.maxDrawdown(), EXACT);
        assertEquals(MONDAY.plusDays(4), risk.maxDrawdownRecovered());
        assertEquals(new RiskSpan(MONDAY.plusDays(4), MONDAY.plusDays(9), 5, true), risk.longestDrawdown());
        assertEquals(risk, ADAPTER.computeHoldings("t", client, "all", MONDAY.plusDays(9), "EUR", false, null)
            .orElseThrow().holdings().get(0).risk(), "the column of the holdings is the one since the first booking");

        Security watched = new Security("Watched", "EUR");
        watched.addPrice(new SecurityPrice(MONDAY, Values.Quote.factorize(5)));
        watched.addPrice(new SecurityPrice(MONDAY.plusDays(1), Values.Quote.factorize(4)));
        client.addSecurity(watched);
        assertNull(detail(client, watched, "all", week, "EUR").risk());

        PortfolioTransaction sale = new PortfolioTransaction();
        sale.setType(PortfolioTransaction.Type.DELIVERY_OUTBOUND);
        sale.setDateTime(MONDAY.plusDays(5).atStartOfDay());
        sale.setSecurity(held);
        sale.setShares(Values.Share.factorize(1));
        sale.setCurrencyCode("EUR");
        sale.setAmount(Values.Amount.factorize(120));
        client.getPortfolios().get(0).addTransaction(sale);
        account.addTransaction(new AccountTransaction(MONDAY.plusDays(8).atStartOfDay(), "EUR", Values.Amount.factorize(1), held,
            AccountTransaction.Type.DIVIDENDS));
        assertEquals(-0.2, detail(client, held, "all", week, "EUR").risk().maxDrawdown(), EXACT);
        assertNull(detail(client, held, "all", Interval.of(MONDAY.plusDays(6), MONDAY.plusDays(9)), "EUR").risk(),
            "a dividend after the sale is no holding");
    }

    private static InstrumentDetail detail(Client client, Security security, String filter, Interval interval, String currency) {
        return ADAPTER.computeInstrumentDetail("t", client, security.getUUID(), filter, interval.getStart(), interval.getEnd(), currency)
            .orElseThrow();
    }

    private static RiskReport risk(Client client, LocalDate to) {
        return ADAPTER.computeRisk("t", client, "all", MONDAY.minusDays(1), to, "EUR");
    }

    /** One share from Monday on, with a price per day: the return is the one of the price. */
    private static Client holding(double... prices) {
        Client client = new Client();
        Security security = new Security("Share", "EUR");
        for (int i = 0; i < prices.length; i++) {
            security.addPrice(new SecurityPrice(MONDAY.plusDays(i), Values.Quote.factorize(prices[i])));
        }
        client.addSecurity(security);
        Portfolio portfolio = new Portfolio("Depot");
        PortfolioTransaction delivery = new PortfolioTransaction();
        delivery.setType(PortfolioTransaction.Type.DELIVERY_INBOUND);
        delivery.setDateTime(MONDAY.atStartOfDay());
        delivery.setSecurity(security);
        delivery.setShares(Values.Share.factorize(1));
        delivery.setCurrencyCode("EUR");
        delivery.setAmount(Values.Amount.factorize(prices[0]));
        portfolio.addTransaction(delivery);
        client.addPortfolio(portfolio);
        return client;
    }

    private Client load(String name) throws Exception {
        if (name.equals("sample")) {
            return ADAPTER.load(Path.of(System.getProperty("folio.fixtures.dir", "../fixtures"), "sample.xml"), null);
        }
        Path file = tempDir.resolve(name + ".xml");
        Files.write(file, WriteHarness.presetXml(name));
        return ADAPTER.load(file, null);
    }
}
