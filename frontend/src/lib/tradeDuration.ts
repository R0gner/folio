import type { IsoDate, TradeItem } from '@/api/types';
import { isoDateDayNumber, todayIsoDate } from '@/lib/dates';
import { formatDurationDays, type DisplayLocale } from '@/lib/format';

type Trade = Pick<TradeItem, 'entryDate' | 'exitDate' | 'holdingPeriodDays'>;

/** Several purchases in one trade: PP gives the average time per share, which is shorter than from start to end. */
export function isAverageDuration(trade: Trade, today: IsoDate = todayIsoDate()): boolean {
  const span = isoDateDayNumber(trade.exitDate ?? today) - isoDateDayNumber(trade.entryDate);
  // One day of tolerance: PP rounds, and counts an open trade to the current time.
  return span - trade.holdingPeriodDays > 1;
}

/** "Ø 17 T." when the start date next to it would suggest another number. */
export function formatTradeDuration(trade: Trade, locale: DisplayLocale, today?: IsoDate): string {
  const text = formatDurationDays(trade.holdingPeriodDays, locale);
  return isAverageDuration(trade, today) ? `Ø ${text}` : text;
}
