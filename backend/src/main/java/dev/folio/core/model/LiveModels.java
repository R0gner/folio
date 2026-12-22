package dev.folio.core.model;

import dev.folio.core.ops.Doc;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;

/** Answers with live quotes. They exist only in memory; the portfolio file never changes through them. */
public final class LiveModels {

    private LiveModels() {}

    public record LiveSettings(
        @Doc("Whether live quotes are loaded while somebody looks; for every file and device of this Folio.")
        boolean enabled
    ) {}

    public record LiveReport(
        String fileId,
        String filter,
        String currency,
        @Doc("Changes whenever a value computed with live quotes can have changed; 0 while there is no live quote.")
        long version,
        @Doc(value = "off: live quotes are turned off; refreshing: quotes are being loaded, ask again after nextPollSeconds; live; closed: every "
            + "quote is from a market that is closed now; unavailable: no security has a live quote.",
            allowed = {"off", "refreshing", "live", "closed", "unavailable"}) String status,
        @Doc("When to ask again. Nothing is loaded unless someone asks.") int nextPollSeconds,
        @Doc("The day dayChange belongs to: the newest one with a price of a held security.") @Nullable LocalDate day,
        @Doc("Time of the newest live quote of a held security; null when no source states one.") @Nullable Instant quotedAt,
        double totalValue,
        double dayChange,
        @Doc("Ratio; null without a change to report.") Double dayChangePct,
        List<LiveQuote> quotes,
        @Doc("Securities without a live quote; they count with their last closing price.") List<LiveGap> gaps
    ) {}

    public record LiveQuote(
        String securityUuid,
        double price,
        @Nullable String currency,
        @Doc("Ratio to the close before; null without one.") Double changePct,
        LocalDate date,
        @Doc("When the price was made; null when the source states only the day.") @Nullable Instant quotedAt,
        String feedId
    ) {}

    public record LiveGap(
        String securityUuid,
        String name,
        @Doc(allowed = {"manual", "end-of-day-only", "needs-login", "needs-key", "needs-plan", "no-quote",
            "closes-missing", "rate-limited", "error"}) String reason
    ) {}
}
