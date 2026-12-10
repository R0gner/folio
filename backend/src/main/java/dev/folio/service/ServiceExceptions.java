package dev.folio.service;

public final class ServiceExceptions {

    private ServiceExceptions() {}

    public static class PortfolioNotFoundException extends RuntimeException {
        public PortfolioNotFoundException(String message) {
            super(message);
        }
    }

    public static class OptimisticLockConflictException extends RuntimeException {
        public OptimisticLockConflictException(String message) {
            super(message);
        }
    }

    public static class DuplicateConflictException extends RuntimeException {
        public DuplicateConflictException(String message) {
            super(message);
        }
    }

    public static class InvalidQueryException extends RuntimeException {
        public InvalidQueryException(String message) {
            super(message);
        }
    }

    public static class ValidationException extends RuntimeException {
        public ValidationException(String message) {
            super(message);
        }
    }

    public static class ReadOnlyException extends RuntimeException {
        public ReadOnlyException(String message) {
            super(message);
        }
    }

    public static class ServiceUnavailableException extends RuntimeException {
        public ServiceUnavailableException(String message) {
            super(message);
        }
    }

    public static class ForbiddenOriginException extends RuntimeException {
        public ForbiddenOriginException(String message) {
            super(message);
        }
    }
}
