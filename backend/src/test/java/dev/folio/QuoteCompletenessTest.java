package dev.folio;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import dev.folio.core.PortfolioClientAdapter;
import dev.folio.core.QuoteCompleteness;
import dev.folio.core.QuoteCompleteness.Gap;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalDate;
import java.util.List;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.model.SecurityPrice;
import name.abuchen.portfolio.money.Values;
import name.abuchen.portfolio.online.QuoteFeed;
import name.abuchen.portfolio.snapshot.QuoteQualityMetrics;
import name.abuchen.portfolio.util.TradeCalendar;
import name.abuchen.portfolio.util.TradeCalendarManager;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/** Missing trading days in the stored quotes, against PP's own metrics. */
class QuoteCompletenessTest {

    private static final LocalDate MONDAY = LocalDate.of(2024, 1, 8);

    @TempDir
    Path tempDir;

    @Test
    void everySecurityCountsLikePp() throws Exception {
        Path file = Files.write(tempDir.resolve("multi-currency.xml"), WriteHarness.presetXml("multi-currency"));
        Client client = new PortfolioClientAdapter().load(file, null);
        int withGaps = 0;
        for (Security security : client.getSecurities()) {
            security.setFeed(QuoteFeed.MANUAL);
            for (int i = security.getPrices().size() - 2; i > 0; i -= i % 7 + 3) security.removePrice(security.getPrices().get(i));
            QuoteQualityMetrics pp = new QuoteQualityMetrics(security);
            QuoteCompleteness ours = QuoteCompleteness.of(security);
            if (pp.getCheckInterval().isEmpty()) {
                assertNull(ours);
                continue;
            }
            assertEquals(pp.getExpectedNumberOfQuotes(), ours.expected(), security.getName());
            assertEquals(pp.getActualNumberOfQuotes(), ours.present(), security.getName());
            assertEquals(ours.expected() - ours.present(), ours.missing());
            assertEquals(ours.missing(), ours.gaps().stream().mapToInt(Gap::days).sum(), security.getName());
            assertEquals(pp.getMissingIntervals().stream().map(i -> i.getStart() + " " + i.getEnd()).toList(),
                ours.gaps().stream().map(g -> g.from() + " " + g.to()).toList(), security.getName());
            if (ours.missing() > 0) withGaps++;
        }
        assertTrue(withGaps > 0);
    }

    @Test
    void aStretchSpansTheWeekendButCountsTradingDaysOnly() {
        // Friday and Monday are missing.
        Security security = security(QuoteFeed.MANUAL, MONDAY, MONDAY.plusDays(1), MONDAY.plusDays(2), MONDAY.plusDays(3), MONDAY.plusDays(8));
        assertEquals(new QuoteCompleteness(MONDAY, MONDAY.plusDays(8), 7, 5, 2,
            List.of(new Gap(MONDAY.plusDays(4), MONDAY.plusDays(7), 2))), QuoteCompleteness.of(security));
    }

    @Test
    void theCalendarOfTheSecurityDecides() {
        // Good Friday 2024: closed in Frankfurt, a day like any other without holidays.
        LocalDate thursday = LocalDate.of(2024, 3, 28);
        Security security = security(QuoteFeed.MANUAL, thursday, thursday.plusDays(5));
        security.setCalendar("de");
        assertEquals(0, QuoteCompleteness.of(security).missing(), "Good Friday and Easter Monday");
        security.setCalendar(TradeCalendarManager.MINIMAL_CALENDAR_CODE);
        TradeCalendar minimal = TradeCalendarManager.getInstance(security);
        int open = (int) thursday.plusDays(1).datesUntil(thursday.plusDays(5)).filter(d -> !minimal.isHoliday(d)).count();
        assertEquals(open, QuoteCompleteness.of(security).missing());
        assertTrue(open > 0);
    }

    @Test
    void theRunningDayIsNotMissingYet() {
        LocalDate today = LocalDate.now();
        Security security = security("YAHOO", today.minusDays(21));
        QuoteCompleteness found = QuoteCompleteness.of(security);
        assertTrue(found.gaps().get(found.gaps().size() - 1).to().isBefore(today));
        assertEquals(found.missing(), found.gaps().stream().mapToInt(Gap::days).sum());

        TradeCalendar calendar = TradeCalendarManager.getInstance(security);
        Security complete = security("YAHOO", today.minusDays(21).datesUntil(today)
            .filter(day -> !calendar.isHoliday(day)).toArray(LocalDate[]::new));
        assertEquals(0, QuoteCompleteness.of(complete).missing());
        assertEquals(List.of(), QuoteCompleteness.of(complete).gaps());
    }

    @Test
    void nothingIsMissingAfterTheLastQuoteWhenNobodyFetchesNewOnes() {
        for (String feed : new String[] {null, "", QuoteFeed.MANUAL}) {
            assertEquals(0, QuoteCompleteness.of(security(feed, MONDAY, MONDAY.plusDays(1))).missing(), feed);
        }
        Security inactive = security("YAHOO", MONDAY, MONDAY.plusDays(1));
        assertTrue(QuoteCompleteness.of(inactive).missing() > 100);
        inactive.setRetired(true);
        assertEquals(0, QuoteCompleteness.of(inactive).missing());
        assertEquals("YAHOO", inactive.getFeed(), "the security itself stays as it is");
        assertNull(QuoteCompleteness.of(security("YAHOO")));
    }

    private static Security security(String feed, LocalDate... days) {
        Security security = new Security("Share", "EUR");
        security.setFeed(feed);
        for (LocalDate day : days) security.addPrice(new SecurityPrice(day, Values.Quote.factorize(10)));
        return security;
    }
}
