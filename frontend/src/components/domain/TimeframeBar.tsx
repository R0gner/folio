import { useTranslation } from 'react-i18next';
import type { TimeframeKey } from '@/api/types';
import { PeriodPicker } from '@/components/domain/PeriodPicker';
import { Button } from '@/components/ui/Button';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { cn } from '@/lib/cn';

/**
 * Fixed presets; the last slot of the bar is the file's custom periods (`PeriodPicker`).
 * 3M is left out so the bar fits seven pills on a phone; add it back here if wanted.
 */
const TIMEFRAME_PRESETS: TimeframeKey[] = ['1M', 'YTD', '1Y', '3Y', '5Y', 'MAX'];

// Minimal look: plain text, the active entry bold with an accent dash
// underneath (::before, since ::after is the pill's enlarged touch area).
const ACTIVE_DASH =
  'before:absolute before:left-1/2 before:-translate-x-1/2 before:bottom-0.5 before:h-0.5 before:w-4 before:rounded-full before:bg-accent before:content-[""]';
const itemClass = (active: boolean) =>
  cn('relative h-8 tap:h-8 text-xs hover:bg-transparent', active ? `text-fg font-semibold ${ACTIVE_DASH}` : 'text-fg-muted hover:text-fg');

interface TimeframeBarProps {
  className?: string;
  /** `grid`: equal cells on phones, inline from md (page modules); `row`: one compact inline row. */
  layout?: 'grid' | 'row';
}

/** Timeframe pills placed directly inside the Performance / Price / Dividends modules. */
export function TimeframeBar({ className, layout = 'grid' }: TimeframeBarProps) {
  const { t } = useTranslation();
  const { timeframe, setTimeframe } = usePortfolio();
  // The fullscreen bar (layout 'row') keeps the pills.
  const style = layout === 'grid' ? { bar: 'mt-1.5 gap-0', item: itemClass } : null;
  const pillClassName =
    layout === 'grid' ? 'px-1 md:px-2.5 text-center justify-center' : 'px-2 shrink-0';

  return (
    <div
      role="group"
      aria-label={t('timeframes.label')}
      className={cn(
        layout === 'grid'
          ? 'grid grid-cols-7 md:inline-flex items-center gap-1'
          : 'flex items-center gap-0.5 min-w-0',
        className,
        style?.bar,
      )}
    >
      {TIMEFRAME_PRESETS.map((tf) => (
        <Button
          key={tf}
          variant={style ? 'ghost' : timeframe === tf ? 'pillActive' : 'pill'}
          size="pill"
          onClick={() => setTimeframe(tf)}
          aria-pressed={timeframe === tf}
          className={cn(pillClassName, style?.item(timeframe === tf))}
        >
          {t(`timeframes.${tf}`)}
        </Button>
      ))}
      <PeriodPicker pillClassName={pillClassName} pillClass={style?.item} />
    </div>
  );
}
