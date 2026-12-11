package dev.folio.core.ops;

import java.util.List;
import java.util.function.Consumer;

/**
 * Per-run context of a changeset.
 *
 * @param preview  true while the executor validates on a throwaway copy: skip external side effects
 *                 (quote downloads), everything else must behave exactly as in the commit run
 * @param source   who asked (e.g. {@code mcp}, {@code folio-ui}); stored as PP transaction source
 * @param warnings collected non-fatal findings, returned to the caller
 * @param progress receives progress events of long operations (e.g. one per analyzed import document);
 *                 may be called from worker threads
 */
public record OpContext(boolean preview, String source, List<String> warnings, Consumer<Object> progress) {

    public OpContext(boolean preview, String source, List<String> warnings) {
        this(preview, source, warnings, event -> {});
    }

    public void warn(String message) {
        warnings.add(message);
    }

    public void report(Object event) {
        progress.accept(event);
    }
}
