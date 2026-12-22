package dev.folio;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import dev.folio.core.ClientViews;
import dev.folio.core.PortfolioClientAdapter;
import dev.folio.core.model.CoreModels.CalculationBooking;
import dev.folio.core.model.CoreModels.CalculationItem;
import dev.folio.core.model.CoreModels.CalculationLine;
import dev.folio.core.model.CoreModels.Contributor;
import dev.folio.core.model.CoreModels.ContributorsReport;
import dev.folio.core.model.CoreModels.MonthlyReturnsReport;
import dev.folio.core.model.CoreModels.PerformanceCalculation;
import dev.folio.core.model.CoreModels.PerformanceKpis;
import dev.folio.core.model.CoreModels.WealthReport;
import dev.folio.core.model.CoreModels.YearReturns;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalDate;
import java.time.YearMonth;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.money.CurrencyConverter;
import name.abuchen.portfolio.snapshot.ClientPerformanceSnapshot;
import name.abuchen.portfolio.snapshot.ClientPerformanceSnapshot.CategoryType;
import name.abuchen.portfolio.snapshot.PerformanceIndex;
import name.abuchen.portfolio.snapshot.security.LazySecurityPerformanceSnapshot;
import name.abuchen.portfolio.util.Interval;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

/** The reports that take a period's result apart, checked against direct Portfolio Performance core calls. */
class PerformanceBreakdownTest {

    private static final PortfolioClientAdapter ADAPTER = new PortfolioClientAdapter();
    private static final LocalDate FROM = LocalDate.of(2019, 3, 12);
    private static final LocalDate TO = LocalDate.of(2021, 8, 17);
    private static Client client;

    @TempDir
    Path tempDir;

    @BeforeAll
    static void load() throws Exception {
        client = ADAPTER.load(Path.of(System.getProperty("folio.fixtures.dir", "../fixtures"), "sample.xml"), null);
    }

    private static List<String> filters() {
        return List.of("all", client.getPortfolios().get(0).getUUID(), client.getAccounts().get(0).getUUID());
    }

    @Test
    void everyMonthIsTheReturnPpComputesForThatMonthAlone() {
        for (String filter : filters()) {
            for (String currency : List.of("EUR", "USD")) {
                MonthlyReturnsReport report = ADAPTER.computeMonthlyReturns("sample", client, filter, FROM, TO, currency);
                assertEquals(LocalDate.of(2019, 2, 28), report.from(), "the first month counts in full");
                assertEquals(LocalDate.of(2021, 8, 31), report.to(), "the last month counts in full");
                assertEquals(List.of(2019, 2020, 2021), report.years().stream().map(YearReturns::year).toList());

                for (YearReturns year : report.years()) {
                    assertEquals(12, year.months().size());
                    LocalDate start = null;
                    LocalDate end = null;
                    for (int m = 1; m <= 12; m++) {
                        YearMonth month = YearMonth.of(year.year(), m);
                        Double actual = year.months().get(m - 1);
                        if (month.atEndOfMonth().isBefore(FROM) || month.atDay(1).isAfter(TO)) {
                            assertNull(actual, month + " is outside the period");
                            continue;
                        }
                        if (start == null) start = month.atDay(1).minusDays(1);
                        end = month.atEndOfMonth();
                        assertEquals(ttwror(filter, currency, month.atDay(1).minusDays(1), end), actual, 1e-7,
                            filter + " " + month);
                    }
                    assertEquals(ttwror(filter, currency, start, end), year.total(), 1e-7, filter + " " + year.year());
                }
            }
        }
    }

    @Test
    void monthsBeforeTheFirstHoldingAreEmpty() {
        LocalDate first = ClientViews.earliestTransactionDate(client);
        MonthlyReturnsReport report =
            ADAPTER.computeMonthlyReturns("sample", client, "all", first.minusYears(3), TO, null);
        assertEquals(first.getYear(), report.years().getFirst().year());
        List<Double> months = report.years().getFirst().months();
        for (int m = 1; m < first.getMonthValue(); m++) assertNull(months.get(m - 1), "month " + m);
        assertFalse(months.get(first.getMonthValue() - 1) == null, "the month of the first booking");
    }

    @Test
    void aFileWithoutBookingsAndAFuturePeriodAreEmptyNotErrors() {
        Client empty = new Client();
        assertEquals(List.of(), ADAPTER.computeMonthlyReturns("e", empty, "all", null, null, null).years());
        assertEquals(List.of(), ADAPTER.computeContributors("e", empty, "all", null, null, null).contributors());

        LocalDate today = LocalDate.now();
        MonthlyReturnsReport report = ADAPTER.computeMonthlyReturns("sample", client, "all", null, today.plusYears(1), null);
        assertFalse(report.to().isAfter(today), "nothing after today");
        assertEquals(today.getYear(), report.years().getLast().year());
        ADAPTER.computeMonthlyReturns("sample", client, "all", today.plusYears(1), today.plusYears(2), null);
        ADAPTER.computeContributors("sample", client, "all", today.plusYears(1), today.plusYears(2), null);
    }

    @Test
    void contributorsAreTheGainAndReturnPpComputesPerSecurity() {
        for (String filter : filters()) {
            for (String currency : List.of("EUR", "USD")) {
                ContributorsReport report = ADAPTER.computeContributors("sample", client, filter, FROM, TO, currency);
                Client view = ClientViews.applyFilter(client, filter);
                CurrencyConverter converter = ClientViews.createConverter(client, currency);
                Interval interval = Interval.of(FROM, TO);

                var records = LazySecurityPerformanceSnapshot.create(view, converter, interval).getRecords();
                assertEquals(records.size(), report.contributors().size());
                Map<String, Contributor> byUuid = new HashMap<>();
                report.contributors().forEach(c -> byUuid.put(c.securityUuid(), c));
                for (var record : records) {
                    Contributor c = byUuid.get(record.getSecurity().getUUID());
                    assertEquals(record.getDelta().getAmount() / 100.0, c.gain(), 0.001, c.name());
                    assertEquals(record.getTrueTimeWeightedRateOfReturn(), c.ttwror(), 1e-7, c.name());
                }
                for (int i = 1; i < report.contributors().size(); i++) {
                    assertTrue(report.contributors().get(i - 1).gain() >= report.contributors().get(i).gain(), "best first");
                }

                var snapshot = new ClientPerformanceSnapshot(view, converter, interval);
                assertEquals(snapshot.getAbsoluteDelta().getAmount() / 100.0, report.totalGain(), 0.001);
                assertEquals(report.totalGain(), report.securitiesGain() + report.otherGain(), 0.001);
                assertEquals(gainWithoutSecurity(snapshot), report.otherGain(), 0.05, filter + " " + currency);
            }
        }
        assertFalse(ADAPTER.computeContributors("sample", client, "all", FROM, TO, null).contributors().isEmpty());
    }

    @ParameterizedTest
    @ValueSource(strings = {"sample", "edge-basic", "retired", "oversell", "plans", "multi-currency"})
    void theCalculationAddsUpToTheFinalValueOnEveryLevel(String file) throws Exception {
        Client c = file.equals("sample") ? client : preset(file);
        List<String> filters = new ArrayList<>(List.of("all"));
        c.getPortfolios().forEach(p -> filters.add(p.getUUID()));
        c.getAccounts().forEach(a -> filters.add(a.getUUID()));
        for (String filter : filters) {
            for (LocalDate from : new LocalDate[] {null, LocalDate.of(2020, 5, 14), LocalDate.of(2024, 6, 30)}) {
                for (String currency : List.of("EUR", "USD")) {
                    String where = filter + " from " + from + " " + currency;
                    PerformanceCalculation report = ADAPTER.computePerformanceCalculation(file, c, filter, from, null, currency);
                    var pp = new ClientPerformanceSnapshot(ClientViews.applyFilter(c, filter),
                        ClientViews.createConverter(c, currency), Interval.of(report.from(), report.to()));

                    double sum = 0;
                    for (CalculationLine line : report.lines()) {
                        if (!line.type().equals("FINAL_VALUE")) sum += line.amount();
                        if (line.type().equals("DIFFERENCE")) {
                            // Converted bookings are rounded one by one; anything larger needs one of PP's known gaps.
                            boolean knownGap = file.equals("oversell") || (file.equals("multi-currency") && currency.equals("USD"));
                            assertTrue(knownGap || Math.abs(line.amount()) <= 0.2, where + " gap " + line.amount());
                            assertTrue(knownGap || !isSingleCurrency(c, currency), where + " has nothing to convert");
                            continue;
                        }
                        boolean cost = line.type().equals("FEES") || line.type().equals("TAXES");
                        long expected = pp.getValue(CategoryType.valueOf(line.type())).getAmount();
                        assertEquals((cost ? -expected : expected) / 100.0, line.amount(), 0.001, where + " " + line.type());
                        assertEquals(line.amount(), line.items().stream().mapToDouble(CalculationItem::amount).sum(), 0.001,
                            where + " " + line.type());
                        for (CalculationItem item : line.items()) {
                            if (List.of("SECURITY", "ACCOUNT", "CURRENCY").contains(item.kind())) {
                                assertEquals(List.of(), item.bookings(), where);
                                continue;
                            }
                            assertEquals(item.amount(), item.bookings().stream().mapToDouble(CalculationBooking::amount).sum(),
                                0.03, where + " " + line.type() + " " + item.kind());
                        }
                    }
                    assertEquals(report.lines().getLast().amount(), sum, 0.001, where);
                    assertEquals("FINAL_VALUE", report.lines().getLast().type());

                    PerformanceKpis kpis = ADAPTER.computePeriodReports(file, c, filter, from, null, currency)
                        .performance().kpis();
                    assertEquals(kpis.absoluteGain(), report.absoluteGain(), 0.001, where);
                    assertEquals(kpis.startValue(), report.lines().getFirst().amount(), 0.001, where);
                    assertEquals(kpis.endValue(), report.lines().getLast().amount(), 0.001, where);
                }
            }
        }
    }

    @ParameterizedTest
    @ValueSource(strings = {"sample", "edge-basic", "retired", "oversell", "plans", "multi-currency"})
    void theLastDayOfTheWealthSeriesIsTheCalculation(String file) throws Exception {
        Client c = file.equals("sample") ? client : preset(file);
        List<String> filters = new ArrayList<>(List.of("all"));
        c.getPortfolios().forEach(p -> filters.add(p.getUUID()));
        c.getAccounts().forEach(a -> filters.add(a.getUUID()));
        int compared = 0;
        for (String filter : filters) {
            for (LocalDate from : new LocalDate[] {null, LocalDate.of(2020, 5, 14), LocalDate.of(2024, 6, 30)}) {
                for (String currency : List.of("EUR", "USD")) {
                    String where = filter + " from " + from + " " + currency;
                    WealthReport wealth = ADAPTER.computeWealth(file, c, filter, from, null, currency);
                    Map<String, Double> lines = new HashMap<>();
                    PerformanceCalculation calculation = ADAPTER.computePerformanceCalculation(file, c, filter, from, null, currency);
                    calculation.lines().forEach(l -> lines.put(l.type(), l.amount()));
                    if (wealth.dates().isEmpty()) {
                        assertEquals(0, lines.get("FINAL_VALUE"), 0.001, where);
                        continue;
                    }
                    compared++;
                    assertEquals(LocalDate.now(), wealth.dates().getLast(), where);
                    for (List<Double> series : List.of(wealth.totalValue(), wealth.investedCapital(), wealth.gain(),
                            wealth.earnings(), wealth.fees(), wealth.taxes())) {
                        assertEquals(wealth.dates().size(), series.size(), where);
                    }
                    assertEquals(lines.get("FINAL_VALUE"), wealth.totalValue().getLast(), 0.001, where);
                    assertEquals(lines.get("INITIAL_VALUE") + lines.get("TRANSFERS"), wealth.investedCapital().getLast(), 0.001, where);
                    // PP's delta contains the gap the calculation lists on its own.
                    assertEquals(calculation.absoluteGain() + lines.getOrDefault("DIFFERENCE", 0.0), wealth.gain().getLast(), 0.001, where);
                    assertEquals(lines.get("EARNINGS"), wealth.earnings().getLast(), 0.001, where);
                    assertEquals(-lines.get("FEES"), wealth.fees().getLast(), 0.001, where);
                    assertEquals(-lines.get("TAXES"), wealth.taxes().getLast(), 0.001, where);
                }
            }
        }
        assertTrue(compared > 0);
    }

    @Test
    void everyDayOfTheWealthSeriesIsTheResultUpToThatDay() {
        WealthReport wealth = ADAPTER.computeWealth("sample", client, "all", FROM, TO, "EUR");
        assertEquals(List.of(FROM, TO), List.of(wealth.dates().getFirst(), wealth.dates().getLast()));
        for (List<Double> series : List.of(wealth.gain(), wealth.earnings(), wealth.fees(), wealth.taxes())) {
            assertEquals(0, series.getFirst(), "the start day belongs to the initial value");
        }
        for (int day = 97; day < wealth.dates().size(); day += 97) {
            LocalDate date = wealth.dates().get(day);
            var pp = new ClientPerformanceSnapshot(client, ClientViews.createConverter(client, "EUR"), Interval.of(FROM, date));
            assertEquals(pp.getValue(CategoryType.FINAL_VALUE).getAmount() / 100.0, wealth.totalValue().get(day), 0.001, "value " + date);
            assertEquals(pp.getValue(CategoryType.EARNINGS).getAmount() / 100.0, wealth.earnings().get(day), 0.001, "earnings " + date);
            assertEquals(pp.getValue(CategoryType.FEES).getAmount() / 100.0, wealth.fees().get(day), 0.001, "fees " + date);
            assertEquals(pp.getValue(CategoryType.TAXES).getAmount() / 100.0, wealth.taxes().get(day), 0.001, "taxes " + date);
        }
    }

    @Test
    void theWealthSeriesIsEmptyWithoutHoldingsAndEndsToday() {
        assertEquals(List.of(), ADAPTER.computeWealth("e", new Client(), "all", null, null, null).dates());
        LocalDate today = LocalDate.now();
        assertEquals(today, ADAPTER.computeWealth("sample", client, "all", null, today.plusYears(1), null).dates().getLast());
        ADAPTER.computeWealth("sample", client, "all", today.plusYears(1), today.plusYears(2), null);
    }

    private Client preset(String name) throws Exception {
        Path file = tempDir.resolve(name + ".xml");
        Files.write(file, WriteHarness.presetXml(name));
        return ADAPTER.load(file, null);
    }

    private static boolean isSingleCurrency(Client c, String currency) {
        return c.getAccounts().stream().allMatch(a -> a.getCurrencyCode().equals(currency))
            && c.getSecurities().stream().allMatch(s -> currency.equals(s.getCurrencyCode()));
    }

    /** Interest, account fees and taxes, currency gains on cash: what no security earned. */
    private static double gainWithoutSecurity(ClientPerformanceSnapshot snapshot) {
        double sum = 0;
        for (CategoryType type : List.of(CategoryType.EARNINGS, CategoryType.FEES, CategoryType.TAXES,
                CategoryType.CURRENCY_GAINS)) {
            boolean cost = type == CategoryType.FEES || type == CategoryType.TAXES;
            for (var position : snapshot.getCategoryByType(type).getPositions()) {
                if (position.getSecurity() != null) continue;
                sum += (cost ? -1 : 1) * position.getValue().getAmount() / 100.0;
            }
        }
        return sum;
    }

    private static double ttwror(String filter, String currency, LocalDate from, LocalDate to) {
        return PerformanceIndex.forClient(ClientViews.applyFilter(client, filter),
            ClientViews.createConverter(client, currency), Interval.of(from, to), new ArrayList<>())
            .getFinalAccumulatedPercentage();
    }
}
