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

    public static class InvalidQueryException extends RuntimeException {
        public InvalidQueryException(String message) {
            super(message);
        }
    }
}
