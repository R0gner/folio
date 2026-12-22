package dev.folio.api;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.core.JsonProcessingException;
import dev.folio.core.CodedException;
import dev.folio.core.ErrorCode;
import dev.folio.core.JsonInputErrors;
import dev.folio.core.model.Nullable;
import io.javalin.http.Context;
import io.javalin.http.HttpResponseException;
import io.javalin.http.HttpStatus;
import java.io.IOException;
import dev.folio.service.ServiceExceptions.*;
import java.util.Map;

/**
 * RFC 9457 Problem Details response record. {@code code} + {@code params} (when the error has an
 * {@link ErrorCode}) let the UI show the message in the user's language; {@code detail} stays English.
 */
@JsonInclude(JsonInclude.Include.NON_NULL)
public record ProblemDetail(
    @Nullable String type,
    @Nullable String title,
    int status,
    @Nullable String detail,
    @Nullable String instance,
    @Nullable String code,
    @Nullable Map<String, Object> params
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
        if (e instanceof FileLockedException) return coded(instance, 423, "locked", "File is locked", e);
        if (e instanceof TooManyAttemptsException) return coded(instance, 429, "too-many-attempts", "Too many attempts", e);
        if (e instanceof PortfolioNotFoundException) return coded(instance, 404, "not-found", "Resource not found", e);
        if (e instanceof InvalidQueryException) return coded(instance, 400, "bad-request", "Invalid request", e);
        if (e instanceof ValidationException) return coded(instance, 422, "unprocessable-entity", "Validation failed", e);
        if (e instanceof JsonProcessingException j) {
            return JsonInputErrors.isMalformed(j)
                ? new ProblemDetail(TYPE_PREFIX + "bad-request", "Invalid request", 400, JsonInputErrors.describe(j), instance, null, null)
                : new ProblemDetail(TYPE_PREFIX + "unprocessable-entity", "Validation failed", 422,
                    JsonInputErrors.describe(j), instance, ErrorCode.INVALID_INPUT.id(), null);
        }
        if (e instanceof HttpResponseException h) return ofHttp(instance, h);
        if (e instanceof IllegalArgumentException) {
            return new ProblemDetail(TYPE_PREFIX + "bad-request", "Invalid request", 400, e.getMessage(), instance, null, null);
        }
        if (e instanceof DuplicateConflictException) return coded(instance, 409, "conflict", "Duplicate resource", e);
        if (e instanceof RevisionConflictException) return coded(instance, 409, "conflict", "Revision conflict", e);
        if (e instanceof OptimisticLockConflictException) return coded(instance, 409, "conflict", "File modified externally", e);
        if (CodedException.codeOf(e) != null) return coded(instance, 500, "internal-error", "Internal server error", e);
        // Unexpected errors keep their raw message (server paths, Java internals) in the log and the
        // notices' error list; the response only says what kind of failure it was.
        if (e instanceof IOException || e instanceof java.io.UncheckedIOException) {
            return new ProblemDetail(TYPE_PREFIX + "internal-error", "Internal server error", 500,
                "Folio could not read or write a file in its data folder (see the server log).", instance,
                ErrorCode.STORAGE_FAILED.id(), null);
        }
        return new ProblemDetail(TYPE_PREFIX + "internal-error", "Internal server error", 500,
            "Unexpected server error (see the server log).", instance, ErrorCode.INTERNAL_ERROR.id(), null);
    }

    /** Javalin's own errors (unknown route, body over the size limit, ...) in the same problem shape. */
    private static ProblemDetail ofHttp(String instance, HttpResponseException e) {
        int status = e.getStatus();
        if (status == HttpStatus.CONTENT_TOO_LARGE.getCode()) {
            return new ProblemDetail(TYPE_PREFIX + "request-too-large", "Request too large", status,
                "The request body exceeds the server's size limit.", instance, ErrorCode.REQUEST_TOO_LARGE.id(), null);
        }
        if (status == HttpStatus.NOT_FOUND.getCode()) {
            return new ProblemDetail(TYPE_PREFIX + "not-found", "Endpoint not found", status,
                "No API route matches " + instance, instance, null, null);
        }
        String slug = switch (status) {
            case 400 -> "bad-request";
            case 401 -> "unauthorized";
            case 403 -> "forbidden";
            case 405 -> "method-not-allowed";
            default -> status >= 500 ? "internal-error" : "http-" + status;
        };
        return new ProblemDetail(TYPE_PREFIX + slug, HttpStatus.forStatus(status).getMessage(), status, e.getMessage(),
            instance, null, null);
    }

    /** {@code e}'s message as detail plus its error code, if any. */
    private static ProblemDetail coded(String instance, int status, String slug, String title, Throwable e) {
        ErrorCode code = CodedException.codeOf(e);
        Map<String, Object> params = CodedException.paramsOf(e);
        return new ProblemDetail(TYPE_PREFIX + slug, title, status, e.getMessage(), instance,
            code == null ? null : code.id(), code == null || params.isEmpty() ? null : params);
    }
}
