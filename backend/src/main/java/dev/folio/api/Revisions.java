package dev.folio.api;

import dev.folio.core.model.Nullable;
import io.javalin.http.Context;

/**
 * HTTP side of settings revisions ({@code SettingsStore}): a read answers with the revision as {@code ETag}, a
 * write may send it back as {@code If-Match} instead of the body's {@code revision} field.
 */
final class Revisions {

    private Revisions() {}

    static <T> T etag(Context ctx, String revision, T body) {
        ctx.header("ETag", "\"" + revision + "\"");
        return body;
    }

    /** The body's revision if given, else the one {@code If-Match} names (one strong or weak tag; {@code *} = none). */
    static @Nullable String expected(Context ctx, @Nullable String bodyRevision) {
        if (bodyRevision != null && !bodyRevision.isBlank()) return bodyRevision;
        String header = ctx.header("If-Match");
        if (header == null || header.isBlank() || header.trim().equals("*")) return null;
        String tag = header.trim();
        if (tag.startsWith("W/")) tag = tag.substring(2);
        return tag.length() >= 2 && tag.startsWith("\"") && tag.endsWith("\"") ? tag.substring(1, tag.length() - 1) : tag;
    }
}
