import { useTranslation } from 'react-i18next';
import type { IsoDate } from '@/api/types';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { cn } from '@/lib/cn';
import { formatDate, formatPercent, percentSign } from '@/lib/format';

export const PERCENT_TEXT = { [-1]: 'text-negative', 0: 'text-fg-muted', 1: 'text-positive' } as const;

/**
 * Change of the latest price against the price before it (backend `changePct`). `compact` adds a
 * short "1T" tag (lists); the full form stands alone next to the price date. The tooltip always
 * names the previous price's date.
 */
export function PriceChange({
  pct,
  previousDate,
  compact = false,
  className,
}: {
  pct: number | null;
  previousDate: IsoDate | null;
  compact?: boolean;
  className?: string;
}) {
  const { t } = useTranslation();
  const { locale } = usePortfolio();
  if (pct === null) return null;
  const since = previousDate ? t('priceChange.since', { date: formatDate(previousDate, locale) }) : undefined;
  return (
    <span className={cn('inline-flex items-baseline gap-1 tabular-nums', className)} title={since}>
      <span className={PERCENT_TEXT[percentSign(pct)]}>{formatPercent(pct, locale, { signed: true, isRatio: true })}</span>
      {compact && <span className="text-[10px] font-medium text-fg-subtle">{t('priceChange.day')}</span>}
    </span>
  );
}
