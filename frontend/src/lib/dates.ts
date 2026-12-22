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
export function parseTimestamp(iso: string | number): Date {
  return new Date(iso);
}

/** The local calendar day of `date` (not `toISOString()`, which is the UTC day). */
function toIsoDate(date: Date): IsoDate {
  const year = String(date.getFullYear()).padStart(4, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}` as IsoDate;
}

/** The calendar day of an instant where the user is. */
export function localDay(iso: string): IsoDate {
  return toIsoDate(parseTimestamp(iso));
}

export function todayIsoDate(): IsoDate {
  return toIsoDate(new Date());
}

/** The calendar day before; as the start of a period it leaves only `isoDate` in it. */
export function dayBefore(isoDate: IsoDate): IsoDate {
  const date = parseIsoDate(isoDate);
  return toIsoDate(localDate(date.getFullYear(), date.getMonth(), date.getDate() - 1));
}

/** Last day of the calendar month before `today`. */
export function endOfLastMonth(today: Date = new Date()): IsoDate {
  return toIsoDate(localDate(today.getFullYear(), today.getMonth(), 0));
}

/** December 31 of the year before `today`. */
export function endOfLastYear(today: Date = new Date()): IsoDate {
  return toIsoDate(localDate(today.getFullYear() - 1, 11, 31));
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

/**
 * The same day `months` earlier, clamped to the month's last day like PP's `LocalDate.minusMonths`
 * (2024-03-31 minus 1 month is 2024-02-29, not `setMonth`'s overflow to 2024-03-02).
 */
function monthsBefore(date: Date, months: number): Date {
  const target = localDate(date.getFullYear(), date.getMonth() - months, 1);
  const lastDay = localDate(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  return localDate(target.getFullYear(), target.getMonth(), Math.min(date.getDate(), lastDay));
}

const TIMEFRAME_MONTHS: Record<Exclude<TimeframeKey, 'MAX' | 'YTD'>, number> = {
  '1M': 1,
  '3M': 3,
  '1Y': 12,
  '3Y': 36,
  '5Y': 60,
};

/**
 * Start of a preset timeframe ending today (local calendar); `undefined` for `MAX`. Like PP, a period is
 * valued from the close of its start day and counts bookings from the next one, so a year starts on 31 December.
 */
export function timeframeStart(timeframe: TimeframeKey, today: Date = new Date()): IsoDate | undefined {
  if (timeframe === 'MAX') return undefined;
  if (timeframe === 'YTD') return endOfLastYear(today);
  return toIsoDate(monthsBefore(today, TIMEFRAME_MONTHS[timeframe]));
}

