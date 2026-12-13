import { ApiError, NetworkError } from '@/api/client';
import i18n from '@/i18n';

/**
 * Human-readable message of a thrown value, in the user's language: API errors with a `code`
 * (backend ErrorCode) are translated from `errors.<code>` with their `params`; others keep the
 * backend's (English) detail.
 */
export function errorMessage(error: unknown): string | undefined {
  if (error instanceof ApiError) {
    const code = error.problem?.code;
    const key = code ? `errors.${code}` : undefined;
    if (key && i18n.exists(key)) return i18n.t(key, error.problem?.params ?? {});
    return error.message;
  }
  if (error instanceof NetworkError) return i18n.t('errors.unreachable');
  return error instanceof Error ? error.message : undefined;
}

/** The server refused a write based on an old revision: the data changed elsewhere since it was loaded. */
export function isRevisionConflict(error: unknown): boolean {
  return error instanceof ApiError && error.status === 409 && error.problem?.code === 'revision-conflict';
}

/** True when trying again cannot help: the server answered that the request itself is wrong (e.g. 404). */
export function isPermanentError(error: unknown): boolean {
  return error instanceof ApiError && error.status >= 400 && error.status < 500 && ![401, 408, 409, 429].includes(error.status);
}
