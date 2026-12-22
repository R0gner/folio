import type { HoldingItem } from '@/api/types';
import { SecurityRows } from '@/components/domain/SecurityRows';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { formatCurrency, formatPercent } from '@/lib/format';

/** Positions as compact rows: weight, market value and unrealized gain. */
export function HoldingRows({ holdings, currency }: { holdings: readonly HoldingItem[]; currency: string }) {
  const { locale } = usePortfolio();
  return (
    <SecurityRows
      rows={holdings.map((h) => ({
        uuid: h.securityUuid,
        name: h.name,
        detail: `${h.ticker || h.isin || h.securityCurrency} · ${formatPercent(h.weight, locale, { isRatio: true, fractionDigits: 1 })}`,
        value: formatCurrency(h.marketValue, currency, locale),
        change: h.unrealizedGainPct,
      }))}
    />
  );
}
