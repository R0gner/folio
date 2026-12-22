package dev.folio.core.live;

import dev.folio.core.model.Nullable;
import java.time.Instant;
import java.util.List;
import name.abuchen.portfolio.model.LatestSecurityPrice;

/**
 * A live quote as a feed answered it.
 *
 * @param quotedAt when the price was made; null when the source names only the day
 * @param currency the unit the source states; null when it states none. PP does not convert, except pence and pounds
 * @param bars     the course of the day in minutes, in order; empty when the source has none
 * @param previousClose the close of the trading day before {@code price}, in its unit; null when the source states none
 * @param opensAt  start of the trading hours the source reports, null when it reports none
 */
public record Quote(String feedId, LatestSecurityPrice price, @Nullable String currency, @Nullable Instant quotedAt, @Nullable Long previousClose,
                    @Nullable Instant opensAt, @Nullable Instant closesAt, List<Bar> bars) {

    /** What was paid in the minute from {@code time} on, in PP's unit for quotes. */
    public record Bar(Instant time, long price) {}

    /**
     * With the course and the close before it from {@code before}, an earlier answer for the same day, if this one lacks
     * them: from the opening to the first trade Yahoo sends the price of the last day without its course.
     */
    public Quote completedBy(Quote before) {
        if (!before.price.getDate().equals(price.getDate())) return this;
        return new Quote(feedId, price, currency, quotedAt, previousClose == null ? before.previousClose : previousClose,
            opensAt, closesAt, bars.isEmpty() ? before.bars : bars);
    }

    /** Whether the source says that nothing is traded at {@code now}. */
    public boolean closedAt(Instant now) {
        return opensAt != null && closesAt != null && (now.isBefore(opensAt) || !now.isBefore(closesAt));
    }
}
