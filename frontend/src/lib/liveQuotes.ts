import type { IsoDate } from '@/api/types';
import { localDay, parseTimestamp, todayIsoDate } from '@/lib/dates';
import { formatTime, type DisplayLocale } from '@/lib/format';

/** `14:30` for a quote of today; undefined for an older one, whose day says more, and when the source states no time. */
export function quoteTime(quotedAt: string | null, day: IsoDate | null, locale: DisplayLocale, today: IsoDate = todayIsoDate()): string | undefined {
  // Both: the price of a US fund belongs to yesterday, but is published after midnight in Europe.
  return quotedAt && day === today && localDay(quotedAt) === today ? formatTime(quotedAt, locale) : undefined;
}

const SHORTEST_AXIS_MS = 60 * 60 * 1000;

/**
 * First and last moment on the time axis of a day, in milliseconds. It covers the trading hours, also what is still to
 * come, except those of a coming day: until its first trade the source sends the course of the day before.
 */
export function dayAxis(times: readonly number[], opensAt?: string | null, closesAt?: string | null): { start: number; end: number } {
  const last = Math.max(...times);
  const hours = opensAt && closesAt ? [parseTimestamp(opensAt).getTime(), parseTimestamp(closesAt).getTime()] : [];
  const all = hours.length > 0 && last < hours[0] ? times : [...times, ...hours];
  const start = Math.min(...all);
  return { start, end: Math.max(...all, start + SHORTEST_AXIS_MS) };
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
