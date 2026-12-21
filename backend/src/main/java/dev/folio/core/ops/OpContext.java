package dev.folio.core.ops;

import dev.folio.core.model.WriteModels.WriteWarning;
import java.util.ArrayList;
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
 * @param prepared what {@link Operation#preparation} fetched for the current operation
 * @param newFeeds securities whose quotes are to be downloaded once the changeset is saved and unlocked
 */
public record OpContext(boolean preview, String source, List<WriteWarning> warnings, Consumer<Object> progress,
                        Object prepared, List<String> newFeeds) {

    public OpContext(boolean preview, String source, List<WriteWarning> warnings, Consumer<Object> progress) {
        this(preview, source, warnings, progress, null, new ArrayList<>());
    }

    /** The same run, seen by the operation {@code result} was prepared for. */
    public OpContext withPrepared(Object result) {
        return new OpContext(preview, source, warnings, progress, result, newFeeds);
    }

    public void loadQuotesAfterwards(String securityUuid) {
        newFeeds.add(securityUuid);
    }

    public void warn(WriteWarning warning) {
        warnings.add(warning);
    }

    public void report(Object event) {
        progress.accept(event);
    }
}
