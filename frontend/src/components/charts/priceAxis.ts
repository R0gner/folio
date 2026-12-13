import type { InstrumentTransaction, IsoDate, PricePoint } from '@/api/types';
import { isoDateDayNumber } from '@/lib/dates';
import { INBOUND_TYPES, OUTBOUND_TYPES } from '@/lib/transactionTypes';

interface MappedTrade {
  tx: InstrumentTransaction;
  kind: 'buy' | 'sell';
  /** Index and date on the time axis. */
  priceIndex: number;
  priceDate: IsoDate;
  /** Marker height: the execution price, or the close where the booking has none (e.g. delivery at 0). */
  markerY: number;
  day: number;
}

/** Time axis of the price chart with its closes (`null` where the axis runs past the quotes) and trade markers. */
interface PriceAxis {
  dates: IsoDate[];
  closes: (number | null)[];
  days: number[];
  trades: MappedTrade[];
}

/** Trades within 3 days of the quotes snap to the nearest quote day. */
const SNAP_TO_QUOTE_DAYS = 3;

/**
 * The time axis runs from the first to the last of quotes and trades: a trade outside the quotes (e.g. after
 * the last manual price) gets its own day at its execution price, so every buy and sell has a marker.
 */
export function buildPriceAxis(prices: PricePoint[], transactions: InstrumentTransaction[]): PriceAxis {
  const priceDays = prices.map((p) => isoDateDayNumber(p.date));
  const firstDay = priceDays.length > 0 ? priceDays[0] : 0;
  const lastDay = priceDays.length > 0 ? priceDays[priceDays.length - 1] : 0;
  const nearQuotes = (day: number) =>
    prices.length > 0 && day >= firstDay - SNAP_TO_QUOTE_DAYS && day <= lastDay + SNAP_TO_QUOTE_DAYS;

  const before = new Set<IsoDate>();
  const after = new Set<IsoDate>();
  const candidates: { tx: InstrumentTransaction; kind: 'buy' | 'sell'; day: number }[] = [];
  for (const tx of transactions) {
    const kind = INBOUND_TYPES.has(tx.type) ? 'buy' : OUTBOUND_TYPES.has(tx.type) ? 'sell' : null;
    if (!kind) continue;
    const day = isoDateDayNumber(tx.date);
    if (!nearQuotes(day)) {
      if (tx.grossPricePerShare === null) continue;
      (prices.length > 0 && day < firstDay ? before : after).add(tx.date);
    }
    candidates.push({ tx, kind, day });
  }

  const head = [...before].sort();
  const tail = [...after].sort();
  const dates = [...head, ...prices.map((p) => p.date), ...tail];
  const closes = [...head.map(() => null), ...prices.map((p) => p.close), ...tail.map(() => null)];
  const days = dates.map(isoDateDayNumber);
  const indexOf = new Map(dates.map((d, i) => [d, i]));

  const trades: MappedTrade[] = [];
  for (const { tx, kind, day } of candidates) {
    const idx = nearQuotes(day)
      ? head.length + findNearestPriceIndex(priceDays, day)
      : (indexOf.get(tx.date) ?? 0);
    trades.push({
      tx,
      kind,
      priceIndex: idx,
      priceDate: dates[idx],
      markerY: tx.grossPricePerShare ?? closes[idx] ?? 0,
      day: days[idx],
    });
  }
  return { dates, closes, days, trades };
}

function findNearestPriceIndex(dayList: number[], target: number): number {
  let lo = 0;
  let hi = dayList.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (dayList[mid] < target) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  if (lo > 0 && Math.abs(dayList[lo - 1] - target) < Math.abs(dayList[lo] - target)) {
    return lo - 1;
  }
  return lo;
}
