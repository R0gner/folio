import type { TFunction } from 'i18next';
import type { HoldingItem } from '@/api/types';
import { formatCurrency, formatPercent } from '@/lib/format';
import type { HoldingsRow } from '@/lib/holdingRows';
import type { ShareModel, ShareRow } from '@/lib/shareImage/model';

interface HoldingsShareInput {
  /** As sorted and filtered on screen. */
  holdings: readonly HoldingItem[];
  /** The rows on screen while grouped by category (folded ones without positions); replaces the plain list. */
  groups?: readonly HoldingsRow[];
  /** All accounts in one row: their names are nobody else's business. Null while searching. */
  cash: { value: number; weight: number | null } | null;
  /** Null while searching: the list is then only a part of it. */
  totalValue: number | null;
  currency: string;
  subtitle: string;
}

/** The list of holdings: name, share of the portfolio and gain in percent; with amounts also the value. */
export function holdingsShareModel({ holdings, groups, cash, totalValue, currency, subtitle }: HoldingsShareInput, t: TFunction): ShareModel {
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
  const holdingRow = (h: HoldingItem, id = h.securityUuid) => row(id, h.name, h.marketValue, h.weight, h.closed ? null : h.unrealizedGainPct);
  const cashRow = (id: string, value: number, weight: number | null) => row(id, t('holdings.cash'), value, weight, null);
  const groupRows = (screen: readonly HoldingsRow[]) =>
    screen.flatMap((r, i): ShareRow[] => {
      if (r.kind === 'group') {
        const { group: g } = r;
        return [{ ...row(g.id, g.name, g.value, g.weight, g.unrealizedGainPct), heading: true, color: g.color }];
      }
      if (r.kind === 'security') return [holdingRow(r.item, `${r.category?.id}:${r.item.securityUuid}`)];
      const g = cash && screen[i - 1]?.kind !== 'cash' ? r.category : undefined;
      return g ? [cashRow(`${g.id}:cash`, g.cashValue, g.cashWeight)] : [];
    });
  return {
    title: t('holdings.title'),
    subtitle,
    figures: totalValue === null ? [] : [{ label: t('holdings.totalValue'), amount: true, text: (locale) => formatCurrency(totalValue, currency, locale) }],
    columns: [t('holdings.weight'), t('holdings.gain')],
    rows: groups
      ? groupRows(groups)
      : [...holdings.map((h) => holdingRow(h)), ...(cash ? [cashRow('cash', cash.value, cash.weight)] : [])],
    moreLabel: (count) => t('share.more', { count }),
  };
}
