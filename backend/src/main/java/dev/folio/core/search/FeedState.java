package dev.folio.core.search;

import dev.folio.core.model.Nullable;

/**
 * Whether a quote feed can be used now, and how much it is preferred.
 *
 * @param state READY, NEEDS_LOGIN or NEEDS_KEY, as in the API
 * @param rank  lower comes first
 */
public record FeedState(String state, int rank) {

    public static final String READY = "READY";
    public static final String NEEDS_LOGIN = "NEEDS_LOGIN";
    public static final String NEEDS_KEY = "NEEDS_KEY";

    /** Answers for one feed and ticker (PP's quote service serves a few sample tickers without login). */
    @FunctionalInterface
    public interface Lookup {
        FeedState of(String feed, @Nullable String ticker);
    }
}
