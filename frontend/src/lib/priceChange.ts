import type { PricePoint } from '@/api/types';

/** Ratio of `price` to an earlier one; null without both. */
export function changeSince(base: number | null | undefined, price: number | null): number | null {
  return base && price !== null && price > 0 ? price / base - 1 : null;
}

/** Change from the first price of a period to `price` (its latest, or that of a scrubbed day); null without both. */
export function priceChange(prices: readonly PricePoint[], price: number | null): { start: PricePoint | undefined; pct: number | null } {
  const start = prices.find((p) => p.close > 0);
  return { start, pct: changeSince(start?.close, price) };
}
