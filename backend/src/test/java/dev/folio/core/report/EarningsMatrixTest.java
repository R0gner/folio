package dev.folio.core.report;

import static org.junit.jupiter.api.Assertions.*;

import dev.folio.core.ClientViews;
import dev.folio.core.PortfolioClientAdapter;
import dev.folio.core.model.CoreModels.*;
import dev.folio.fixtures.Presets;
import java.time.LocalDate;
import java.util.List;
import java.util.Objects;
import name.abuchen.portfolio.model.AccountTransaction;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.money.CurrencyConverter;
import name.abuchen.portfolio.money.MutableMoney;
import name.abuchen.portfolio.snapshot.ClientPerformanceSnapshot;
import name.abuchen.portfolio.util.Interval;
import org.junit.jupiter.api.Test;

/** Earnings per security and month, and the running total of a year, equal the earnings PP core reports for them. */
class EarningsMatrixTest {

    private static final double CENT = 0.0051;
    private final Client client = Presets.find("multi-currency").orElseThrow()
        .build(Presets.DEFAULT_SEED, Presets.DEFAULT_AS_OF, 1);
    private final CurrencyConverter converter = ClientViews.createConverter(client, "EUR");

    /** Dividends of a security, or all earnings without one, in PP's own performance snapshot. */
    private double pp(String security, LocalDate from, LocalDate to) {
        MutableMoney sum = MutableMoney.of("EUR");
        // PP's interval leaves out its first day.
        new ClientPerformanceSnapshot(client, converter, Interval.of(from.minusDays(1), to)).getEarnings().stream()
            .map(pair -> pair.getTransaction())
            .filter(AccountTransaction.class::isInstance).map(AccountTransaction.class::cast)
            .filter(tx -> security == null || tx.getType() == AccountTransaction.Type.DIVIDENDS
                && tx.getSecurity().getUUID().equals(security))
            .forEach(tx -> {
                var gross = converter.convert(tx.getDateTime(), tx.getGrossValue());
                if (tx.getType() == AccountTransaction.Type.INTEREST_CHARGE) sum.subtract(gross);
                else sum.add(gross);
            });
        return sum.getAmount() / 100.0;
    }

    private DividendsReport report(LocalDate from, LocalDate to) {
        return new PortfolioClientAdapter().computeDividends("f", client, "all", from, to, "EUR");
    }

    @Test
    void monthsOfASecurityAreThoseOfPortfolioPerformance() {
        DividendsReport report = report(null, Presets.DEFAULT_AS_OF);
        assertFalse(report.bySecurity().isEmpty());
        for (SecurityDividends security : report.bySecurity()) {
            assertEquals(security.totalAmount(), security.years().stream().mapToDouble(SecurityEarningsYear::gross).sum(), CENT);
            for (SecurityEarningsYear year : security.years()) {
                assertEquals(12, year.months().size());
                assertEquals(year.gross(), year.months().stream().filter(Objects::nonNull).mapToDouble(v -> v).sum(), CENT);
                for (int m = 1; m <= 12; m++) {
                    LocalDate first = LocalDate.of(year.year(), m, 1);
                    double expected = pp(security.securityUuid(), first, first.plusMonths(1).minusDays(1));
                    Double value = year.months().get(m - 1);
                    assertEquals(expected, value != null ? value : 0.0, CENT, security.name() + " " + first);
                }
            }
            List<Integer> years = security.years().stream().map(SecurityEarningsYear::year).toList();
            assertEquals(years.stream().sorted(java.util.Comparator.reverseOrder()).toList(), years);
        }
    }

    @Test
    void theRunningTotalEndsWithTheMonthOfTheReport() {
        LocalDate to = LocalDate.of(2024, 5, 15);
        DividendsReport report = report(LocalDate.of(2023, 1, 1), to);
        assertTrue(report.calendar().years().size() > 1);
        for (EarningsCalendarRow year : report.calendar().years()) {
            for (int m = 1; m <= 12; m++) {
                LocalDate first = LocalDate.of(year.year(), m, 1);
                Double value = year.cumulative().get(m - 1);
                if (first.isAfter(to)) {
                    assertNull(value);
                    continue;
                }
                LocalDate end = first.plusMonths(1).minusDays(1);
                assertEquals(pp(null, LocalDate.of(year.year(), 1, 1), end.isAfter(to) ? to : end), value, CENT, first.toString());
            }
        }
    }
}
