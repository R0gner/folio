package dev.folio.api;

import com.fasterxml.jackson.annotation.JsonInclude;
import dev.folio.core.CodedException;
import dev.folio.core.ErrorCode;
import io.javalin.http.Context;
import dev.folio.service.ServiceExceptions.*;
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
    private static final String TYPE_PREFIX = "https://folio.local/problems/";

    public static void write(Context ctx, int status, String slug, String title, String detail) {
        write(ctx, new ProblemDetail(TYPE_PREFIX + slug, title, status, detail, ctx.path(), null, null));
    }

    public static void write(Context ctx, ProblemDetail problem) {
        ctx.status(problem.status());
        ctx.json(problem);
        ctx.contentType(CONTENT_TYPE);
    }

    /** The problem an exception maps to: one table for HTTP errors and errors inside a stream. */
    public static ProblemDetail of(String instance, Throwable e) {
        if (e instanceof ForbiddenOriginException) return coded(instance, 403, "forbidden-origin", "Forbidden origin", e);
        if (e instanceof ReadOnlyException) return coded(instance, 403, "read-only", "Read-only mode enabled", e);
        if (e instanceof ServiceUnavailableException) return coded(instance, 503, "service-unavailable", "Portfolio temporarily unavailable", e);
        if (e instanceof PortfolioNotFoundException) return coded(instance, 404, "not-found", "Resource not found", e);
        if (e instanceof InvalidQueryException) return coded(instance, 400, "bad-request", "Invalid request", e);
        if (e instanceof ValidationException) return coded(instance, 422, "unprocessable-entity", "Validation failed", e);
        if (e instanceof IllegalArgumentException) {
            return new ProblemDetail(TYPE_PREFIX + "bad-request", "Invalid request", 400, e.getMessage(), instance, null, null);
        }
        if (e instanceof DuplicateConflictException) return coded(instance, 409, "conflict", "Duplicate resource", e);
        if (e instanceof OptimisticLockConflictException) return coded(instance, 409, "conflict", "File modified externally", e);
        if (CodedException.codeOf(e) != null) return coded(instance, 500, "internal-error", "Internal server error", e);
        return new ProblemDetail(TYPE_PREFIX + "internal-error", "Internal server error", 500,
            e.getMessage() != null ? e.getMessage() : "Unexpected error", instance, null, null);
    }

    /** {@code e}'s message as detail plus its error code, if any. */
    private static ProblemDetail coded(String instance, int status, String slug, String title, Throwable e) {
        ErrorCode code = CodedException.codeOf(e);
        Map<String, Object> params = CodedException.paramsOf(e);
        return new ProblemDetail(TYPE_PREFIX + slug, title, status, e.getMessage(), instance,
            code == null ? null : code.id(), code == null || params.isEmpty() ? null : params);
    }
}
