import { ApiError, NetworkError } from '@/api/client';
import type { WriteWarning } from '@/api/types';
import i18n from '@/i18n';
import { feedName } from '@/lib/feedName';
import { formatShares, type DisplayLocale } from '@/lib/format';

/**
 * Human-readable message of a thrown value, in the user's language: API errors with a `code`
 * (backend ErrorCode) are translated from `errors.<code>` with their `params`; others keep the
 * backend's (English) detail.
 */
export function errorMessage(error: unknown): string | undefined {
  if (error instanceof ApiError) {
    const code = error.problem?.code;
    const key = code ? `errors.${code}` : undefined;
    if (key && i18n.exists(key)) return i18n.t(key, sourceNamed(error.problem?.params ?? {}));
    return error.message;
  }
  if (error instanceof NetworkError) return i18n.t('errors.unreachable');
  return error instanceof Error ? error.message : undefined;
}

/** `source` is PP's name of the quote feed `feed`. */
const sourceNamed = (params: Record<string, unknown>) =>
  typeof params.feed === 'string' ? { ...params, source: feedName(i18n.t, params.feed, String(params.source)) } : params;

/** The backend ErrorCode of an API error (e.g. `rules-changed`), if any. */
export function errorCode(error: unknown): string | undefined {
  return error instanceof ApiError ? error.problem?.code : undefined;
}

/** Non-fatal write warning in the user's language; falls back to the backend's English message. */
export function warningMessage(warning: WriteWarning, locale: DisplayLocale): string {
  const key = `warnings.${warning.code}`;
  const { shares } = warning.params;
  const params = typeof shares === 'number' ? { ...warning.params, shares: formatShares(shares, locale) } : warning.params;
  return i18n.exists(key) ? i18n.t(key, params) : warning.message;
}

/** Codes of a write based on an old `version`: the data changed elsewhere since it was loaded (#317). */
const VERSION_CONFLICT_CODES = new Set(['rules-changed', 'keys-changed', 'dashboards-changed']);

/** The server refused a write whose `expectedVersion` is no longer current; reloading shows the current data. */
export function isVersionConflict(error: unknown): boolean {
  return error instanceof ApiError && error.status === 409 && VERSION_CONFLICT_CODES.has(error.problem?.code ?? '');
}

/** A query that failed asks once more, unless the answer would be the same. */
export function retryQuery(failureCount: number, error: unknown): boolean {
  return failureCount < 1 && !isPermanentError(error) && !(error instanceof ApiError && error.status === 401);
}

/** True when trying again cannot help: the server answered that the request itself is wrong (e.g. 404). */
export function isPermanentError(error: unknown): boolean {
  return error instanceof ApiError && error.status >= 400 && error.status < 500 && ![401, 408, 409, 429].includes(error.status);
}
