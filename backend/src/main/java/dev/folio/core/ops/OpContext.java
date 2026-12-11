package dev.folio.core.ops;

import java.util.List;

/**
 * Per-run context of a changeset.
 *
 * @param preview  true while the executor validates on a throwaway copy: skip external side effects
 *                 (quote downloads), everything else must behave exactly as in the commit run
 * @param source   who asked (e.g. {@code mcp}, {@code folio-ui}); stored as PP transaction source
 * @param warnings collected non-fatal findings, returned to the caller
 */
public record OpContext(boolean preview, String source, List<String> warnings) {

    public void warn(String message) {
        warnings.add(message);
    }
}
