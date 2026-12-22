package dev.folio.core;

import dev.folio.core.ops.Doc;
import java.time.LocalDate;
import java.util.List;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.online.QuoteFeed;
import name.abuchen.portfolio.snapshot.QuoteQualityMetrics;
import name.abuchen.portfolio.util.Interval;
import name.abuchen.portfolio.util.TradeCalendar;
import name.abuchen.portfolio.util.TradeCalendarManager;

/** How complete the stored quotes of a security are by its trading calendar (PP's "Data quality of quotes"). */
public record QuoteCompleteness(
    @Doc("Day of the first stored quote.") LocalDate from,
    @Doc("Last day that counts: today, or the last stored quote when nothing fetches new ones.") LocalDate to,
    @Doc("Days that should have a quote: present + missing.") int expected,
    int present,
    int missing,
    @Doc("The stretches of missing trading days, oldest first.") List<Gap> gaps
) {

    /** {@code days}: trading days; weekends and holidays inside the stretch do not count. */
    public record Gap(LocalDate from, LocalDate to, int days) {}

    /** Null without stored quotes. */
    public static QuoteCompleteness of(Security security) {
        QuoteQualityMetrics metrics = new QuoteQualityMetrics(endsWithLastQuote(security) ? manual(security) : security);
        Interval checked = metrics.getCheckInterval().orElse(null);
        if (checked == null) return null;
        TradeCalendar calendar = TradeCalendarManager.getInstance(security);
        LocalDate today = LocalDate.now();
        // PP already misses the close of the running day, which cannot be there yet.
        int running = metrics.getMissingIntervals().stream().anyMatch(gap -> gap.getEnd().equals(today)) ? 1 : 0;
        int expected = metrics.getExpectedNumberOfQuotes() - running;
        return new QuoteCompleteness(checked.getStart(), checked.getEnd().minusDays(running), expected,
            metrics.getActualNumberOfQuotes(), expected - metrics.getActualNumberOfQuotes(),
            metrics.getMissingIntervals().stream()
                .map(gap -> gap.getStart().datesUntil(gap.getEnd().plusDays(1))
                    .filter(day -> day.isBefore(today) && !calendar.isHoliday(day)).toList())
                .filter(days -> !days.isEmpty())
                .map(days -> new Gap(days.get(0), days.get(days.size() - 1), days.size()))
                .toList());
    }

    /** Nobody fetches quotes for a security without a source or an inactive one, so none is missing after the last. */
    private static boolean endsWithLastQuote(Security security) {
        return CoreStrings.blankToNull(security.getFeed()) == null || security.isRetired();
    }

    /** PP counts up to the last stored quote for this feed only. */
    private static Security manual(Security security) {
        Security copy = security.deepCopy();
        copy.setFeed(QuoteFeed.MANUAL);
        return copy;
    }
}
