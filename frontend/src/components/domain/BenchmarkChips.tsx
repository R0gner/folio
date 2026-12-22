import { X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { Benchmark, IsoDate } from '@/api/types';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { formatDate, formatPercent } from '@/lib/format';

export interface BenchmarkChip extends Benchmark {
  color: string;
  /** Return at the end of the line; null without prices or holdings in the period, undefined while loading. */
  value: number | null | undefined;
  /** Last day of a line that ends clearly before the period; its return covers less time than the others. */
  endsOn?: IsoDate;
}

const CHIP = 'inline-flex min-w-0 max-w-full items-center gap-1.5 rounded-full border border-border px-2.5 text-xs h-7 tap:h-9';

/** Legend of the compared lines with the return of each; with `onRemove` a tap removes a comparison. */
export function BenchmarkChips({
  portfolio,
  benchmarks,
  onRemove,
}: {
  /** The main line; `name` is that of the applied filter, null for the whole portfolio. */
  portfolio: { name: string | null; color: string; value: number | null | undefined };
  benchmarks: readonly BenchmarkChip[];
  onRemove?: (id: string) => void;
}) {
  const { t } = useTranslation();
  const { locale } = usePortfolio();
  const content = (color: string, name: string, value: number | null | undefined, endsOn?: IsoDate, kind?: Benchmark['kind']) => (
    <>
      <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: color }} aria-hidden="true" />
      <span className="max-w-64 truncate text-fg">{name}</span>
      {value !== undefined && (
        <span className="shrink-0 tabular-nums text-fg-muted">
          {value === null ? t(kind === 'SECURITY' ? 'overview.compareNoPrices' : 'overview.compareNoHoldings') : formatPercent(value, locale, { isRatio: true, signed: true, fractionDigits: 1 })}
          {value !== null && endsOn && ` ${t('overview.compareUntil', { date: formatDate(endsOn, locale, 'monthYear') })}`}
        </span>
      )}
    </>
  );
  return (
    <ul className="flex flex-wrap gap-1.5 px-3.5 pt-1 pb-1.5 md:px-5" aria-label={t('overview.compare')}>
      <li className={CHIP}>{content(portfolio.color, portfolio.name ?? t('overview.comparePortfolio'), portfolio.value)}</li>
      {benchmarks.map((b) => (
        <li key={b.id} className="min-w-0 max-w-full">
          {onRemove ? (
            <button
              type="button"
              onClick={() => onRemove(b.id)}
              title={t('overview.compareRemove', { name: b.name })}
              className={`${CHIP} relative cursor-pointer hover:bg-surface-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 tap:after:absolute tap:after:inset-x-0 tap:after:-inset-y-1 tap:after:content-[""]`}
            >
              {content(b.color, b.name, b.value, b.endsOn, b.kind)}
              <X className="h-3.5 w-3.5 shrink-0 text-fg-muted" aria-hidden="true" />
              <span className="sr-only">{t('overview.compareRemove', { name: b.name })}</span>
            </button>
          ) : (
            <span className={CHIP}>{content(b.color, b.name, b.value, b.endsOn, b.kind)}</span>
          )}
        </li>
      ))}
    </ul>
  );
}
