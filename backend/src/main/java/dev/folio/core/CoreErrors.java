package dev.folio.core;

import java.util.Map;

/**
 * Exceptions core code throws for bad input; the service layer maps them to 400/409/404 and keeps
 * their {@link ErrorCode}.
 */
public final class CoreErrors {

    private CoreErrors() {}

    public static class CoreValidationException extends CodedException {
        public CoreValidationException(String message) { super(message); }
        public CoreValidationException(ErrorCode code, Map<String, Object> params, String message) { super(code, params, message); }
    }

    public static class CoreDuplicateException extends CodedException {
        public CoreDuplicateException(String message) { super(message); }
        public CoreDuplicateException(ErrorCode code, Map<String, Object> params, String message) { super(code, params, message); }
    }

    public static class CoreNotFoundException extends CodedException {
        public CoreNotFoundException(String message) { super(message); }
        public CoreNotFoundException(ErrorCode code, Map<String, Object> params, String message) { super(code, params, message); }
    }
}
