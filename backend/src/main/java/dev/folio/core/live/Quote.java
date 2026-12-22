package dev.folio.core.live;

import dev.folio.core.model.Nullable;
import java.time.Instant;
import name.abuchen.portfolio.model.LatestSecurityPrice;

/**
 * A live quote as a feed answered it.
 *
 * @param quotedAt when the price was made; null when the source names only the day
 * @param currency the unit the source states; null when it states none. PP does not convert, except pence and pounds
 * @param opensAt  start of the trading hours the source reports, null when it reports none
 */
public record Quote(String feedId, LatestSecurityPrice price, @Nullable String currency, @Nullable Instant quotedAt,
                    @Nullable Instant opensAt, @Nullable Instant closesAt) {

    /** Whether the source says that nothing is traded at {@code now}. */
    public boolean closedAt(Instant now) {
        return opensAt != null && closesAt != null && (now.isBefore(opensAt) || !now.isBefore(closesAt));
    }
}
