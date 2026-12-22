import { useState } from 'react';
import { Maximize2, Minimize2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { FullscreenCard } from '@/components/charts/FullscreenCard';
import { WealthChart } from '@/components/charts/WealthChart';
import { getChartThemeTokens, wealthColor } from '@/components/charts/chartTheme';
import { ShowMaxPerformance } from '@/components/domain/ShowMax';
import { TimeframeBar } from '@/components/domain/TimeframeBar';
import { Button } from '@/components/ui/Button';
import { EmptyState, QueryState } from '@/components/ui/QueryState';
import { Skeleton } from '@/components/ui/Skeleton';
import { usePersistentState } from '@/hooks/usePersistentState';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useWealthQuery } from '@/hooks/useQueries';
import { cn } from '@/lib/cn';
import { DEFAULT_WEALTH_SERIES, isWealthSeriesList, toggleWealthSeries, WEALTH_SERIES, type WealthSeries } from '@/lib/wealthSeries';

const HEIGHT = 'h-[235px] sm:h-[290px]';

/** Value, invested capital, gain and what was earned and paid, per day; the legend switches the lines. */
export function Wealth() {
  const { t } = useTranslation();
  const query = useWealthQuery();
  const [shown, setShown] = usePersistentState<WealthSeries[]>('folio.performance.wealthSeries', DEFAULT_WEALTH_SERIES, {
    storage: 'local',
    isValid: isWealthSeriesList,
  });
  const [fullscreenOpen, setFullscreenOpen] = useState(false);

  const card = (full: boolean) => {
    const toggleLabel = t(full ? 'overview.closeFullscreen' : 'overview.expandChart');
    const Icon = full ? Minimize2 : Maximize2;
    const height = full ? 'flex-1 min-h-0 w-full' : HEIGHT;
    return (
      <QueryState
        query={query}
        loading={
          <div className="px-3.5 pb-3.5 md:px-5 md:pb-5">
            <Skeleton className="h-[320px] w-full" />
          </div>
        }
        isEmpty={(report) => report.dates.length === 0}
        emptyTitle={t('performance.monthlyEmpty')}
        emptyAction={<ShowMaxPerformance />}
        errorClassName="p-3.5 md:px-5 md:pb-5 md:pt-0"
      >
        {(report) => (
          <div className={cn('transition-opacity duration-150', full && 'flex min-h-0 flex-1 flex-col', query.isPlaceholderData && 'opacity-80')}>
            <div className={cn('flex items-start justify-between gap-2 px-3.5 pb-2 md:px-5', full && 'pt-2.5 md:pt-3.5')}>
              <Legend shown={shown} onToggle={(series) => setShown(toggleWealthSeries(shown, series))} />
              <Button variant="ghost" size="icon" className="-mt-1" onClick={() => setFullscreenOpen(!full)} aria-label={toggleLabel} title={toggleLabel}>
                <Icon className="h-4 w-4" />
              </Button>
            </div>
            <div className={cn('px-1 md:px-4', full && 'flex min-h-0 flex-1 flex-col')}>
              {shown.length > 0 ? (
                <WealthChart report={report} shown={shown} className={height} />
              ) : (
                <div className={cn('flex items-center justify-center', height)}>
                  <EmptyState title={t('performance.wealth.none')} />
                </div>
              )}
            </div>
            {!full && <p className="px-3.5 pb-3.5 pt-1 text-xs text-fg-muted md:px-5 md:pb-5">{t('performance.wealth.hint')}</p>}
            {full && (
              <div className="flex justify-center px-2.5 pb-2 md:justify-start md:px-5 md:pb-3">
                <TimeframeBar className="w-full md:w-auto" />
              </div>
            )}
          </div>
        )}
      </QueryState>
    );
  };

  return (
    <>
      {card(false)}
      <FullscreenCard open={fullscreenOpen} onOpenChange={setFullscreenOpen} label={t('performance.wealth.title')}>
        {card(true)}
      </FullscreenCard>
    </>
  );
}

function Legend({ shown, onToggle }: { shown: readonly WealthSeries[]; onToggle: (series: WealthSeries) => void }) {
  const { t } = useTranslation();
  const { theme } = usePortfolio();
  const tokens = getChartThemeTokens(theme);
  return (
    <div role="group" aria-label={t('performance.wealth.legend')} className="flex flex-wrap gap-1.5 tap:gap-y-2">
      {WEALTH_SERIES.map((series) => {
        const on = shown.includes(series);
        const color = wealthColor(series, tokens);
        return (
          <button
            key={series}
            type="button"
            aria-pressed={on}
            onClick={() => onToggle(series)}
            className={cn(
              'relative inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full border px-2.5 text-xs transition-colors hover:bg-surface-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 tap:h-9 tap:after:absolute tap:after:inset-x-0 tap:after:-inset-y-1 tap:after:content-[""]',
              on ? 'border-border-strong bg-surface-subtle text-fg' : 'border-border text-fg-muted',
            )}
          >
            <span
              className="h-2 w-2 shrink-0 rounded-full border"
              style={{ borderColor: color, backgroundColor: on ? color : 'transparent' }}
              aria-hidden="true"
            />
            {t(`performance.wealth.series.${series}`)}
          </button>
        );
      })}
    </div>
  );
}
