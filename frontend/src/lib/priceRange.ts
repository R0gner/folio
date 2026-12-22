import type { PriceRange } from '@/api/types';
import { formatPrice, type DisplayLocale } from '@/lib/format';

export function priceRangeText(range: PriceRange, currency: string | null, locale: DisplayLocale): string {
  return `${formatPrice(range.low, currency, locale)} – ${formatPrice(range.high, currency, locale)}`;
}

/** Whether a column id is one of `usePriceColumns` (they need the price figures loaded). */
export const isPriceColumn = (id: string): boolean => ['price', 'allTimeHigh', 'limit', 'limitDistance'].includes(id) || id.startsWith('change:');
