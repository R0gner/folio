import type { IsoDate, OverviewResponse } from '@/api/types';
import { isoDateDayNumber, todayIsoDate } from '@/lib/dates';
import { formatCurrency, formatDate, formatPercent, formatWeekday, type SupportedLocale } from '@/lib/format';

/** Beyond this many days back a weekday name would be ambiguous. */
const WEEKDAY_LIMIT = 6;

/**
 * Change of the last day with prices, with that day unless it is today: `+€355.07 (+0.38%) · Friday`,
 * with the date when it is more than six days back. `undefined` without such a day.
 */
export function dayChangeText(
  kpis: Pick<OverviewResponse['kpis'], 'dayChange' | 'dayChangePct' | 'dayChangeDate'> | undefined,
  currency: string,
  locale: SupportedLocale,
  today: IsoDate = todayIsoDate(),
): string | undefined {
  if (!kpis?.dayChangeDate) return undefined;
  const amount = formatCurrency(kpis.dayChange, currency, locale, { signed: true });
  const change = `${amount} (${formatPercent(kpis.dayChangePct, locale, { signed: true, isRatio: true })})`;
  const daysAgo = isoDateDayNumber(today) - isoDateDayNumber(kpis.dayChangeDate);
  if (daysAgo === 0) return change;
  const day =
    daysAgo > 0 && daysAgo <= WEEKDAY_LIMIT
      ? formatWeekday(kpis.dayChangeDate, locale)
      : formatDate(kpis.dayChangeDate, locale);
  return `${change} · ${day}`;
}
