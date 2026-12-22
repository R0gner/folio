package dev.folio.core.ops;

import dev.folio.core.Download;
import dev.folio.core.model.WriteModels.WriteWarning;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.function.Consumer;
import java.util.function.Supplier;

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
 * @param download slot of the current operation, see {@link #downloaded}
 * @param newFeeds securities whose quotes are to be downloaded once the changeset is saved and unlocked
 */
public record OpContext(boolean preview, String source, List<WriteWarning> warnings, Consumer<Object> progress,
                        Object prepared, DownloadSlot download, List<String> newFeeds) {

    public OpContext(boolean preview, String source, List<WriteWarning> warnings, Consumer<Object> progress) {
        this(preview, source, warnings, progress, null, new DownloadSlot(), new ArrayList<>());
    }

    /** The same run, seen by the operation {@code result} was prepared for. */
    public OpContext withPrepared(Object result) {
        return new OpContext(preview, source, warnings, progress, result, download, newFeeds);
    }

    public OpContext withDownload(DownloadSlot slot) {
        return new OpContext(preview, source, warnings, progress, prepared, slot, newFeeds);
    }

    /**
     * For an operation that needs the network and the state of the file: {@code plan} reads the model in the preview,
     * the download then runs without any lock, and the commit gets it with its answers. Empty in every preview.
     */
    public <D extends Download> Optional<D> downloaded(Supplier<D> plan) {
        Optional<D> answered = download.get(plan);
        return preview ? Optional.empty() : answered;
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
