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

interface TimeframeBarProps {
  className?: string;
  /** `grid`: equal cells on phones, inline from md (page modules); `row`: one compact inline row. */
  layout?: 'grid' | 'row';
}

/** Timeframe pills placed directly inside the Performance / Price / Dividends modules. */
export function TimeframeBar({ className, layout = 'grid' }: TimeframeBarProps) {
  const { t } = useTranslation();
  const { timeframe, setTimeframe } = usePortfolio();
  const pillClassName =
    layout === 'grid' ? 'h-9 md:h-7 px-1 md:px-2.5 text-center justify-center' : 'h-7 px-2 shrink-0';

  return (
    <div
      role="group"
      aria-label={t('timeframes.label')}
      className={cn(
        layout === 'grid'
          ? 'grid grid-cols-7 md:inline-flex items-center gap-1'
          : 'flex items-center gap-0.5 min-w-0',
        className,
      )}
    >
      {TIMEFRAME_PRESETS.map((tf) => (
        <Button
          key={tf}
          variant={timeframe === tf ? 'pillActive' : 'pill'}
          size="sm"
          onClick={() => setTimeframe(tf)}
          aria-pressed={timeframe === tf}
          className={pillClassName}
        >
          {t(`timeframes.${tf}`)}
        </Button>
      ))}
      <PeriodPicker pillClassName={pillClassName} />
    </div>
  );
}
