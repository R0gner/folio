package dev.folio.core;

import java.util.Map;

/** Base of Folio's exceptions: optional {@link ErrorCode} + parameters for a translated UI message. */
public class CodedException extends RuntimeException {

    private final ErrorCode code;
    private final Map<String, Object> params;

    public CodedException(String message) {
        this(null, Map.of(), message, null);
    }

    public CodedException(ErrorCode code, Map<String, Object> params, String message) {
        this(code, params, message, null);
    }

    public CodedException(ErrorCode code, Map<String, Object> params, String message, Throwable cause) {
        super(message, cause);
        this.code = code;
        this.params = params == null ? Map.of() : Map.copyOf(params);
    }

    public ErrorCode code() {
        return code;
    }

    public Map<String, Object> params() {
        return params;
    }

    /** Code of {@code e} if it carries one. */
    public static ErrorCode codeOf(Throwable e) {
        return e instanceof CodedException c ? c.code : null;
    }

    public static Map<String, Object> paramsOf(Throwable e) {
        return e instanceof CodedException c ? c.params : Map.of();
    }
}
