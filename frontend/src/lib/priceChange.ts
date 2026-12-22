import type { PricePoint } from '@/api/types';

/** Change from the first price of a period to `price` (its latest, or that of a scrubbed day); null without both. */
export function priceChange(prices: readonly PricePoint[], price: number | null): { start: PricePoint | undefined; pct: number | null } {
  const start = prices.find((p) => p.close > 0);
  return { start, pct: start && price !== null && price > 0 ? price / start.close - 1 : null };
}
