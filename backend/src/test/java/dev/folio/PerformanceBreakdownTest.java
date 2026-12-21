package dev.folio;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import dev.folio.core.ClientViews;
import dev.folio.core.PortfolioClientAdapter;
import dev.folio.core.model.CoreModels.Contributor;
import dev.folio.core.model.CoreModels.ContributorsReport;
import dev.folio.core.model.CoreModels.MonthlyReturnsReport;
import dev.folio.core.model.CoreModels.YearReturns;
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

/** The reports that take a period's result apart, checked against direct Portfolio Performance core calls. */
class PerformanceBreakdownTest {

    private static final PortfolioClientAdapter ADAPTER = new PortfolioClientAdapter();
    private static final LocalDate FROM = LocalDate.of(2019, 3, 12);
    private static final LocalDate TO = LocalDate.of(2021, 8, 17);
    private static Client client;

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
