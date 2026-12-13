/**
 * The only module that turns strings into `Date`s (ESLint `no-restricted-syntax` forbids
 * `new Date(x)` and `Date.parse` everywhere else).
 *
 * A date-only value (`2024-02-29`, Java `LocalDate`: booking dates, price dates, periods) is a calendar
 * day, not an instant. `new Date('2024-02-29')` reads it as UTC midnight, so formatting it in local time
 * shows the previous day west of UTC (#82, #234). Date-only values are typed `IsoDate` and become `Date`s
 * at local midnight; instants (`createdAt`, with offset) go through `parseTimestamp`.
 */
import type { IsoDate, TimeframeKey } from '@/api/types';


const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** True for a real calendar day in `YYYY-MM-DD` form (`2024-02-30` is not). */
export function isIsoDate(value: unknown): value is IsoDate {
  if (typeof value !== 'string') return false;
  const match = DATE_ONLY.exec(value);
  if (!match) return false;
  const d = localDate(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return d.getMonth() === Number(match[2]) - 1 && d.getDate() === Number(match[3]);
}

/** A literal or `<input type="date">` value as `IsoDate`; throws on anything else. */
export function asIsoDate(value: string): IsoDate {
  if (!isIsoDate(value)) throw new RangeError(`Not a YYYY-MM-DD date: ${value}`);
  return value;
}

function localDate(year: number, monthIndex: number, day: number): Date {
  // The constructor maps years 0-99 to 1900-1999; setFullYear does not.
  const date = new Date(2000, 0, 1);
  date.setFullYear(year, monthIndex, day);
  return date;
}

/** The calendar day at local midnight, ready for `Intl.DateTimeFormat`. Invalid input gives an invalid `Date`. */
export function parseIsoDate(isoDate: IsoDate): Date {
  const match = DATE_ONLY.exec(isoDate);
  if (!match) return new Date(NaN);
  return localDate(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

/** An instant with time and offset (audit log, backups, `createdAt`). */
export function parseTimestamp(iso: string): Date {
  return new Date(iso);
}

/** The local calendar day of `date` (not `toISOString()`, which is the UTC day). */
export function toIsoDate(date: Date): IsoDate {
  const year = String(date.getFullYear()).padStart(4, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}` as IsoDate;
}

export function todayIsoDate(): IsoDate {
  return toIsoDate(new Date());
}

/** First day of a `YYYY-MM` month. */
export function monthStart(yearMonth: string): IsoDate {
  return `${yearMonth}-01` as IsoDate;
}

/**
 * Days since 1970-01-01 as a timezone-free number, for spacing and nearest-day lookups on a chart axis
 * (differences are whole days, also across DST changes).
 */
export function isoDateDayNumber(isoDate: IsoDate): number {
  const match = DATE_ONLY.exec(isoDate);
  if (!match) return 0;
  return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])) / 86_400_000;
}

/** First day of a preset timeframe ending today (local calendar); `undefined` for `MAX`. */
export function timeframeStart(timeframe: TimeframeKey, today: Date = new Date()): IsoDate | undefined {
  const start = new Date(today.getTime());
  switch (timeframe) {
    case 'MAX':
      return undefined;
    case '1M':
      start.setMonth(start.getMonth() - 1);
      break;
    case '3M':
      start.setMonth(start.getMonth() - 3);
      break;
    case 'YTD':
      start.setMonth(0, 1);
      break;
    case '1Y':
      start.setFullYear(start.getFullYear() - 1);
      break;
    case '3Y':
      start.setFullYear(start.getFullYear() - 3);
      break;
    case '5Y':
      start.setFullYear(start.getFullYear() - 5);
      break;
  }
  return toIsoDate(start);
}
