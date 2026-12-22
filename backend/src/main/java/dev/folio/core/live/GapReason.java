package dev.folio.core.live;

/** Why a security has no live quote; the web UI translates {@code live.gap.<id>}. */
public enum GapReason {
    /** No quote source, the manual one, or a retired security. */
    MANUAL("manual"),
    END_OF_DAY_ONLY("end-of-day-only"),
    NEEDS_LOGIN("needs-login"),
    NEEDS_KEY("needs-key"),
    /** The Portfolio Performance account has no plan with live quotes. */
    NEEDS_PLAN("needs-plan"),
    /** The source knows no price for this ticker. */
    NO_QUOTE("no-quote"),
    /** There is a live quote, but not the close before it: the change of the day would span several days. */
    CLOSES_MISSING("closes-missing"),
    RATE_LIMITED("rate-limited"),
    ERROR("error");

    private final String id;

    GapReason(String id) {
        this.id = id;
    }

    public String id() {
        return id;
    }
}
