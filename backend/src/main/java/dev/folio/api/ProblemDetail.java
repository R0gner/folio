package dev.folio.api;

import io.javalin.http.Context;

/**
 * RFC 9457 Problem Details response record.
 */
public record ProblemDetail(
    String type,
    String title,
    int status,
    String detail,
    String instance
) {
    public static final String CONTENT_TYPE = "application/problem+json";

    public static void write(Context ctx, int status, String slug, String title, String detail) {
        ProblemDetail problem = new ProblemDetail(
            "https://folio.local/problems/" + slug,
            title,
            status,
            detail,
            ctx.path()
        );
        ctx.status(status);
        ctx.json(problem);
        ctx.contentType(CONTENT_TYPE);
    }
}
