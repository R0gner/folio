import { useTranslation } from 'react-i18next';
import type { IsoDate } from '@/api/types';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { cn } from '@/lib/cn';
import { formatDate, formatPercent, percentSign } from '@/lib/format';

export const PERCENT_TEXT = { [-1]: 'text-negative', 0: 'text-fg-muted', 1: 'text-positive' } as const;

/**
 * Change of the latest price against the price before it (backend `changePct`). `period` adds a
 * short tag ("1T") where no column head names it. The tooltip always
 * names the previous price's date.
 */
export function PriceChange({
  pct,
  previousDate,
  period,
  className,
}: {
  pct: number | null;
  previousDate: IsoDate | null;
  period?: string;
  className?: string;
}) {
  const { t } = useTranslation();
  const { locale } = usePortfolio();
  if (pct === null) return null;
  const since = previousDate ? t('priceChange.since', { date: formatDate(previousDate, locale) }) : undefined;
  return (
    <span className={cn('inline-flex items-baseline gap-1 tabular-nums', className)} title={since}>
      <span className={PERCENT_TEXT[percentSign(pct)]}>{formatPercent(pct, locale, { signed: true, isRatio: true })}</span>
      {period && <span className="text-[10px] font-medium text-fg-subtle">{period}</span>}
    </span>
  );
}
