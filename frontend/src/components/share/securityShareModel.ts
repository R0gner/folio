import type { TFunction } from 'i18next';
import type { InstrumentDetailResponse } from '@/api/types';
import { formatPercent, formatPrice, formatPriceAxis, percentSign } from '@/lib/format';
import { priceChange } from '@/lib/priceChange';
import type { ShareModel } from '@/lib/shareImage/model';
import { shareLineOption, WIDE_CHART } from './shareCharts';

/** Price and change of a security over the period (at least two prices). Prices are public, so the image never has an amount or a trade. */
export function securityShareModel({ security, prices }: InstrumentDetailResponse, subtitle: string, t: TFunction): ShareModel {
  // The end of the curve, not the latest price: a period may lie in the past.
  const price = prices[prices.length - 1].close;
  const { pct } = priceChange(prices, price);
  return {
    title: security.name,
    subtitle,
    figures: [
      { label: t('share.priceChange'), trend: ({ [-1]: 'negative', 0: 'neutral', 1: 'positive' } as const)[percentSign(pct)], text: (locale) => formatPercent(pct, locale, { isRatio: true, signed: true }) },
      { label: t('holdings.price'), text: (locale) => formatPrice(price, security.currency, locale) },
      ...(security.isin ? [{ label: 'ISIN', text: () => security.isin ?? '' }] : []),
    ],
    chart: {
      ...WIDE_CHART,
      option: (theme, locale) =>
        shareLineOption(
          {
            dates: prices.map((p) => p.date),
            values: prices.map((p) => p.close),
            baseline: prices[0].close,
            axis: (v) => formatPriceAxis(v, security.currency, locale),
          },
          theme,
          locale,
        ),
    },
  };
}
