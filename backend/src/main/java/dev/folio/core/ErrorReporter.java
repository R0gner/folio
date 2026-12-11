package dev.folio.core;

import java.util.function.BiConsumer;

/**
 * Where unexpected errors go besides the log: the service layer plugs in its error log (shown as
 * "Fehler" in the web UI). Core code calls {@link #report} for crashes that are not a provider's
 * normal answer (RuntimeException inside PP core); expected failures stay log-only.
 */
public final class ErrorReporter {

    private static volatile BiConsumer<String, Throwable> sink = (where, e) -> { };

    private ErrorReporter() {}

    public static void setSink(BiConsumer<String, Throwable> newSink) {
        sink = newSink == null ? (where, e) -> { } : newSink;
    }

    /** @param where short context, e.g. "Quote fetch (feed PP)" or "POST /api/v1/files/x/changes" */
    public static void report(String where, Throwable e) {
        try {
            sink.accept(where, e);
        } catch (RuntimeException ignored) {
            // reporting must never break the caller
        }
    }
}
