import type { TFunction } from 'i18next';
import { areAmountsHidden, formatShares, formatSignedShares, type DisplayLocale } from '@/lib/format';

/** "3 shares", "1 share"; while share counts are hidden always the plural, which would else tell one from many. */
export function shareCountText(
  shares: number,
  t: TFunction,
  locale: DisplayLocale,
  { signed = false, maxDecimals }: { signed?: boolean; maxDecimals?: number } = {},
): string {
  return t('instrument.shareCount', {
    count: areAmountsHidden(locale) ? 2 : shares,
    shares: signed ? formatSignedShares(shares, locale) : formatShares(shares, locale, maxDecimals),
  });
}
