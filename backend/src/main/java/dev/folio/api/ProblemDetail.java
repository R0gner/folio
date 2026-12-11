package dev.folio.api;

import com.fasterxml.jackson.annotation.JsonInclude;
import dev.folio.core.CodedException;
import dev.folio.core.ErrorCode;
import io.javalin.http.Context;
import java.util.Map;

/**
 * RFC 9457 Problem Details response record. {@code code} + {@code params} (when the error has an
 * {@link ErrorCode}) let the UI show the message in the user's language; {@code detail} stays English.
 */
@JsonInclude(JsonInclude.Include.NON_NULL)
public record ProblemDetail(
    String type,
    String title,
    int status,
    String detail,
    String instance,
    String code,
    Map<String, Object> params
) {
    public static final String CONTENT_TYPE = "application/problem+json";

    public static void write(Context ctx, int status, String slug, String title, String detail) {
        write(ctx, status, slug, title, detail, null, null);
    }

    /** Writes {@code e}'s message as detail and its error code, if any. */
    public static void write(Context ctx, int status, String slug, String title, Throwable e) {
        ErrorCode code = CodedException.codeOf(e);
        Map<String, Object> params = CodedException.paramsOf(e);
        write(ctx, status, slug, title, e.getMessage(), code == null ? null : code.id(),
            code == null || params.isEmpty() ? null : params);
    }

    private static void write(Context ctx, int status, String slug, String title, String detail, String code,
                              Map<String, Object> params) {
        ProblemDetail problem = new ProblemDetail(
            "https://folio.local/problems/" + slug,
            title,
            status,
            detail,
            ctx.path(),
            code,
            params
        );
        ctx.status(status);
        ctx.json(problem);
        ctx.contentType(CONTENT_TYPE);
    }
}
