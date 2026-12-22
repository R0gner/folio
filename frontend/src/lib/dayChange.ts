import type { IsoDate, OverviewResponse } from '@/api/types';
import { isoDateDayNumber, todayIsoDate } from '@/lib/dates';
import { formatCurrency, formatDate, formatPercent, formatWeekday, type DisplayLocale } from '@/lib/format';

/** Beyond this many days back a weekday name would be ambiguous. */
const WEEKDAY_LIMIT = 6;

export interface DayChange {
  /** `+€355.07 (+0.38%)`. */
  change: string;
  /** Today: the time of the newest quote, if known. Otherwise the weekday, or the date when it is more than six days back. */
  when?: string;
  isToday: boolean;
}

type DayKpis = Pick<OverviewResponse['kpis'], 'dayChange' | 'dayChangePct' | 'dayChangeDate'>;

/** Change of the last day with prices; `undefined` without such a day. `quoteTime` is that of today's newest live quote. */
export function dayChange(
  kpis: DayKpis | undefined,
  currency: string,
  locale: DisplayLocale,
  quoteTime?: string,
  today: IsoDate = todayIsoDate(),
): DayChange | undefined {
  if (!kpis?.dayChangeDate) return undefined;
  const amount = formatCurrency(kpis.dayChange, currency, locale, { signed: true });
  const change = `${amount} (${formatPercent(kpis.dayChangePct, locale, { signed: true, isRatio: true })})`;
  const daysAgo = isoDateDayNumber(today) - isoDateDayNumber(kpis.dayChangeDate);
  if (daysAgo === 0) return { change, when: quoteTime, isToday: true };
  const day =
    daysAgo > 0 && daysAgo <= WEEKDAY_LIMIT
      ? formatWeekday(kpis.dayChangeDate, locale)
      : formatDate(kpis.dayChangeDate, locale);
  return { change, when: day, isToday: false };
}

/** `dayChange` as one text: `+€355.07 (+0.38%) · Friday`. */
export function dayChangeText(...args: Parameters<typeof dayChange>): string | undefined {
  const day = dayChange(...args);
  return day && [day.change, day.when].filter(Boolean).join(' · ');
}
