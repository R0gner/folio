package dev.folio.service;

import dev.folio.core.CodedException;
import dev.folio.core.ErrorCode;
import java.util.Map;

/** Service exceptions; each may carry an {@link ErrorCode} so the UI can show a translated message. */
public final class ServiceExceptions {

    private ServiceExceptions() {}

    public static class PortfolioNotFoundException extends CodedException {
        public PortfolioNotFoundException(String message) {
            super(message);
        }

        public PortfolioNotFoundException(ErrorCode code, Map<String, Object> params, String message) {
            super(code, params, message);
        }
    }

    public static class OptimisticLockConflictException extends CodedException {
        public OptimisticLockConflictException(String message) {
            super(message);
        }

        public OptimisticLockConflictException(ErrorCode code, Map<String, Object> params, String message) {
            super(code, params, message);
        }
    }

    /** A settings write based on a revision that is no longer current (see {@link SettingsStore}). */
    public static class RevisionConflictException extends OptimisticLockConflictException {
        public RevisionConflictException(ErrorCode code, Map<String, Object> params, String message) {
            super(code, params, message);
        }
    }

    public static class DuplicateConflictException extends CodedException {
        public DuplicateConflictException(String message) {
            super(message);
        }

        public DuplicateConflictException(ErrorCode code, Map<String, Object> params, String message) {
            super(code, params, message);
        }
    }

    public static class InvalidQueryException extends CodedException {
        public InvalidQueryException(String message) {
            super(message);
        }

        public InvalidQueryException(ErrorCode code, Map<String, Object> params, String message) {
            super(code, params, message);
        }
    }

    public static class ValidationException extends CodedException {
        public ValidationException(String message) {
            super(message);
        }

        public ValidationException(ErrorCode code, Map<String, Object> params, String message) {
            super(code, params, message);
        }
    }

    public static class ReadOnlyException extends CodedException {
        public ReadOnlyException(String message) {
            super(message);
        }

        public ReadOnlyException(ErrorCode code, Map<String, Object> params, String message) {
            super(code, params, message);
        }
    }

    public static class ServiceUnavailableException extends CodedException {
        public ServiceUnavailableException(String message) {
            super(message);
        }

        public ServiceUnavailableException(ErrorCode code, Map<String, Object> params, String message) {
            super(code, params, message);
        }
    }

    /** The file is password protected and nobody has opened it since Folio started. */
    public static class FileLockedException extends CodedException {
        public FileLockedException(ErrorCode code, Map<String, Object> params, String message) {
            super(code, params, message);
        }
    }

    public static class TooManyAttemptsException extends CodedException {
        public TooManyAttemptsException(ErrorCode code, Map<String, Object> params, String message) {
            super(code, params, message);
        }
    }

    public static class ForbiddenOriginException extends CodedException {
        public ForbiddenOriginException(String message) {
            super(message);
        }

        public ForbiddenOriginException(ErrorCode code, Map<String, Object> params, String message) {
            super(code, params, message);
        }
    }
}
