import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { TimeframeKey } from '@/api/types';
import { PeriodPicker } from '@/components/domain/PeriodPicker';
import { Button } from '@/components/ui/Button';
import type { DayView } from '@/hooks/useDayView';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { cn } from '@/lib/cn';

/**
 * Fixed presets, after 1D where the page has a day view; the last slot of the bar is the file's custom periods (`PeriodPicker`).
 * 3M is left out so the bar fits eight pills on a phone; add it back here if wanted.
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
  /** The page's day view, adds 1D in front. */
  day?: DayView;
}

/** Timeframe pills placed directly inside the Performance / Price / Dividends modules. */
export function TimeframeBar({ className, layout = 'grid', day }: TimeframeBarProps) {
  const { t } = useTranslation();
  const { timeframe, setTimeframe } = usePortfolio();
  // The period chosen when the reason was asked for: another one hides it.
  const [explainedAt, setExplainedAt] = useState<typeof timeframe | null>(null);
  const dayOffered = day?.offered ?? false;
  const dayActive = dayOffered && Boolean(day?.active);
  const reason = day && !day.available && !dayActive ? (day.gap ? t(`live.gap.${day.gap}`) : t('day.unavailable')) : undefined;
  // The fullscreen bar (layout 'row') keeps the pills.
  const style = layout === 'grid' ? { bar: 'mt-1.5 gap-0', item: itemClass } : null;
  const pillClassName =
    layout === 'grid' ? 'px-1 md:px-2.5 text-center justify-center' : 'px-2 shrink-0';

  const isActive = (tf: TimeframeKey) => !dayActive && timeframe === tf;

  return (
    <div
      role="group"
      aria-label={t('timeframes.label')}
      className={cn(
        layout === 'grid'
          ? 'grid md:inline-flex md:flex-wrap items-center gap-1'
          : 'flex items-center gap-0.5 min-w-0',
        layout === 'grid' && (dayOffered ? 'grid-cols-8' : 'grid-cols-7'),
        className,
        style?.bar,
      )}
    >
      {day && dayOffered && (
        // Not `disabled`: a tap says why there is no course of the day.
        <Button
          variant={style ? 'ghost' : dayActive ? 'pillActive' : 'pill'}
          size="pill"
          onClick={() => (day.available ? day.open() : setExplainedAt(explainedAt === timeframe ? null : timeframe))}
          aria-pressed={dayActive}
          aria-disabled={!day.available && !dayActive}
          title={reason}
          className={cn(pillClassName, style?.item(dayActive), !day.available && !dayActive && 'opacity-40')}
        >
          {t('timeframes.1D')}
        </Button>
      )}
      {TIMEFRAME_PRESETS.map((tf) => (
        <Button
          key={tf}
          variant={style ? 'ghost' : isActive(tf) ? 'pillActive' : 'pill'}
          size="pill"
          onClick={() => {
            setExplainedAt(null);
            setTimeframe(tf);
          }}
          aria-pressed={isActive(tf)}
          className={cn(pillClassName, style?.item(isActive(tf)))}
        >
          {t(`timeframes.${tf}`)}
        </Button>
      ))}
      <PeriodPicker pillClassName={pillClassName} pillClass={style?.item} inactive={dayActive} />
      {dayOffered && reason && explainedAt === timeframe && (
        <p role="status" className="col-span-full w-full px-1 pb-1 text-xs text-fg-muted md:px-2.5">
          {reason}
        </p>
      )}
    </div>
  );
}
