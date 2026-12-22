import type { TFunction } from 'i18next';
import type { HoldingItem } from '@/api/types';
import { formatCurrency, formatPercent } from '@/lib/format';
import type { ShareModel, ShareRow } from '@/lib/shareImage/model';

interface HoldingsShareInput {
  /** As sorted and filtered on screen. */
  holdings: readonly HoldingItem[];
  /** All accounts in one row: their names are nobody else's business. Null while searching. */
  cash: { value: number; weight: number | null } | null;
  /** Null while searching: the list is then only a part of it. */
  totalValue: number | null;
  currency: string;
  subtitle: string;
}

/** The list of holdings: name, share of the portfolio and gain in percent; with amounts also the value. */
export function holdingsShareModel({ holdings, cash, totalValue, currency, subtitle }: HoldingsShareInput, t: TFunction): ShareModel {
  const row = (id: string, name: string, value: number, weight: number | null, gain: number | null): ShareRow => ({
    id,
    name,
    detail: { amount: true, text: (locale) => formatCurrency(value, currency, locale) },
    cells: [
      { tone: 'strong', text: (locale) => formatPercent(weight, locale, { isRatio: true, fractionDigits: 1 }) },
      {
        tone: gain ? (gain > 0 ? 'positive' : 'negative') : 'muted',
        text: (locale) => (gain === null ? '' : formatPercent(gain, locale, { isRatio: true, signed: true, fractionDigits: 1 })),
      },
    ],
  });
  return {
    title: t('holdings.title'),
    subtitle,
    figures: totalValue === null ? [] : [{ label: t('holdings.totalValue'), amount: true, text: (locale) => formatCurrency(totalValue, currency, locale) }],
    columns: [t('holdings.weight'), t('holdings.gain')],
    rows: [
      ...holdings.map((h) => row(h.securityUuid, h.name, h.marketValue, h.weight, h.closed ? null : h.unrealizedGainPct)),
      ...(cash ? [row('cash', t('holdings.cash'), cash.value, cash.weight, null)] : []),
    ],
    moreLabel: (count) => t('share.more', { count }),
  };
}
