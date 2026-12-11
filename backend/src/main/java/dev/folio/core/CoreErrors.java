package dev.folio.core;

/**
 * Exceptions core code throws for bad input; the service layer maps them to 400/409/404.
 */
public final class CoreErrors {

    private CoreErrors() {}

    public static class CoreValidationException extends RuntimeException {
        public CoreValidationException(String message) { super(message); }
    }

    public static class CoreDuplicateException extends RuntimeException {
        public CoreDuplicateException(String message) { super(message); }
    }

    public static class CoreNotFoundException extends RuntimeException {
        public CoreNotFoundException(String message) { super(message); }
    }
}
