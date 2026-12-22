import type { InstrumentTransaction, IsoDate, PricePoint, SecurityEventInfo } from '@/api/types';
import { isoDateDayNumber } from '@/lib/dates';
import { INBOUND_TYPES, OUTBOUND_TYPES } from '@/lib/transactionTypes';

interface MarkerSpot {
  /** Index and date on the time axis. */
  priceIndex: number;
  priceDate: IsoDate;
  /** Marker height: the execution price of a trade, else (also for a booking without one) the close. */
  markerY: number;
}

/** A booking or an event (split, note) on the price chart. */
export type PriceMarker = MarkerSpot &
  ({ kind: 'buy' | 'sell' | 'dividend'; tx: InstrumentTransaction } | { kind: 'event'; event: SecurityEventInfo });

/** Time axis of the price chart with its closes (`null` where the axis runs past the quotes) and its markers. */
interface PriceAxis {
  dates: IsoDate[];
  closes: (number | null)[];
  markers: PriceMarker[];
}

/** Markers within 3 days of the quotes snap to the nearest quote day. */
const SNAP_TO_QUOTE_DAYS = 3;

/**
 * The time axis runs from the first to the last of quotes and trades: a trade outside the quotes (e.g. after
 * the last manual price) gets its own day at its execution price, so every buy and sell has a marker.
 * Dividends and events sit on the price curve, so those outside the quotes have none.
 */
export function buildPriceAxis(
  prices: PricePoint[],
  transactions: InstrumentTransaction[],
  events: SecurityEventInfo[] = [],
): PriceAxis {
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
  const indexOf = new Map(dates.map((d, i) => [d, i]));

  const nearestQuote = (day: number) => head.length + findNearestPriceIndex(priceDays, day);

  const markers: PriceMarker[] = [];
  for (const { tx, kind, day } of candidates) {
    const idx = nearQuotes(day) ? nearestQuote(day) : (indexOf.get(tx.date) ?? 0);
    markers.push({ kind, tx, priceIndex: idx, priceDate: dates[idx], markerY: tx.grossPricePerShare ?? closes[idx] ?? 0 });
  }
  const onCurve = (date: IsoDate): MarkerSpot | null => {
    const day = isoDateDayNumber(date);
    if (!nearQuotes(day)) return null;
    const idx = nearestQuote(day);
    return { priceIndex: idx, priceDate: dates[idx], markerY: closes[idx] ?? 0 };
  };
  for (const tx of transactions) {
    const spot = tx.type === 'DIVIDENDS' && onCurve(tx.date);
    if (spot) markers.push({ kind: 'dividend', tx, ...spot });
  }
  for (const event of events) {
    // Dividends are shown from the bookings.
    const spot = event.type !== 'DIVIDEND_PAYMENT' && onCurve(event.date);
    if (spot) markers.push({ kind: 'event', event, ...spot });
  }
  return { dates, closes, markers };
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
