import { localDay, todayIsoDate } from '@/lib/dates';
import { formatTime, type DisplayLocale } from '@/lib/format';

/** `14:30` for a quote of today; undefined for an older one, whose day says more, and when the source states no time. */
export function quoteTime(quotedAt: string | null, locale: DisplayLocale): string | undefined {
  return quotedAt && localDay(quotedAt) === todayIsoDate() ? formatTime(quotedAt, locale) : undefined;
}

/** A URL has to stay below the 8 KB a server accepts as request line. */
const MAX_SECURITIES = 150;

/** What an open page needs quotes for besides the held securities. */
export interface LiveScope {
  /** Uuids, comma-separated. */
  securities?: string;
  /** The one security whose page is open; its quote is loaded more often. */
  focus?: string;
}

/** Several parts of a page as one request; sorted, so the order they appear in does not ask again. */
export function mergeScopes(scopes: readonly LiveScope[]): LiveScope {
  const uuids = new Set(scopes.flatMap((s) => s.securities?.split(',') ?? []));
  return {
    securities: [...uuids].slice(0, MAX_SECURITIES).sort().join(',') || undefined,
    focus: scopes.find((s) => s.focus)?.focus,
  };
}
