import { ApiError } from '@/api/client';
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
  return error instanceof Error ? error.message : undefined;
}
