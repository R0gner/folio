import { useTranslation } from 'react-i18next';
import type { TimeframeKey } from '@/api/types';
import { Button } from '@/components/ui/Button';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { cn } from '@/lib/cn';

export const TIMEFRAMES: TimeframeKey[] = ['1M', '3M', 'YTD', '1Y', '3Y', '5Y', 'MAX'];

interface TimeframeBarProps {
  className?: string;
}

/**
 * Clean inline timeframe pill strip placed directly inside the Performance / Price / Dividends modules.
 */
export function TimeframeBar({ className }: TimeframeBarProps) {
  const { t } = useTranslation();
  const { timeframe, setTimeframe } = usePortfolio();

  return (
    <div
      role="group"
      aria-label="Timeframe"
      className={cn(
        'grid grid-cols-7 md:inline-flex items-center gap-1',
        className,
      )}
    >
      {TIMEFRAMES.map((tf) => (
        <Button
          key={tf}
          variant={timeframe === tf ? 'pillActive' : 'pill'}
          size="sm"
          onClick={() => setTimeframe(tf)}
          aria-pressed={timeframe === tf}
          className="h-9 md:h-7 px-1 md:px-2.5 text-center justify-center"
        >
          {t(`timeframes.${tf}`)}
        </Button>
      ))}
    </div>
  );
}
