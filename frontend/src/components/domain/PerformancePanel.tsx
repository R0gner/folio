import { useState } from 'react';
import { Maximize2, Minimize2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { FullscreenCard } from '@/components/charts/FullscreenCard';
import { PerformanceChart } from '@/components/charts/PerformanceChart';
import { TimeframeBar } from '@/components/domain/TimeframeBar';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/QueryState';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { Skeleton } from '@/components/ui/Skeleton';
import { useHistoryOverlay } from '@/hooks/useHistoryOverlay';
import { usePerformanceQuery } from '@/hooks/useQueries';
import { cn } from '@/lib/cn';

/** Performance chart with its mode switch and timeframe bar: on the page and, the same, full screen. */
export function PerformancePanel() {
  const { t } = useTranslation();
  const [chartMode, setChartMode] = useState<'percent' | 'value'>('value');
  const [fullscreenOpen, setFullscreenOpen] = useHistoryOverlay('chart');
  const performanceQuery = usePerformanceQuery();
  const performanceInitialLoading = !performanceQuery.data && performanceQuery.isPending;

  const performanceCard = (full: boolean) => (
    <>
      <div className="flex items-center justify-between gap-2 px-3.5 pt-2.5 pb-1 md:px-5 md:pt-3.5">
        <SegmentedControl
          value={chartMode}
          onValueChange={setChartMode}
          ariaLabel={t('overview.performanceChart')}
          options={[
            { value: 'value', label: t('overview.performanceModeValue') },
            { value: 'percent', label: t('overview.performanceModePercent') },
          ]}
        />
        <Button
          variant="ghost"
          size="icon"
          onClick={() => setFullscreenOpen(!full)}
          aria-label={t(full ? 'overview.closeFullscreen' : 'overview.expandChart')}
          title={t(full ? 'overview.closeFullscreen' : 'overview.expandChart')}
        >
          {full ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
        </Button>
      </div>
      <div
        className={cn(
          'px-1 md:px-4 transition-opacity duration-150',
          full && 'flex-1 min-h-0 flex flex-col',
          performanceQuery.isPlaceholderData ? 'opacity-80' : 'opacity-100',
        )}
      >
        {performanceInitialLoading ? (
          <div className="px-2.5 py-2 md:px-0">
            <Skeleton className="h-[240px] w-full" />
          </div>
        ) : performanceQuery.data && performanceQuery.data.series.length > 0 ? (
          <PerformanceChart
            series={performanceQuery.data.series}
            cashflows={performanceQuery.data.cashflows}
            mode={chartMode}
            currency={performanceQuery.data.currency}
            className={full ? 'flex-1 min-h-0 w-full' : 'h-[235px] sm:h-[290px]'}
          />
        ) : (
          <EmptyState title={t('overview.noData')} />
        )}
      </div>
      {/* Timeframe pills belong to the chart: no divider, close under the axis */}
      <div className="px-2.5 pb-2 md:px-5 md:pb-3 flex justify-center md:justify-start">
        <TimeframeBar className="w-full md:w-auto" />
      </div>
    </>
  );

  return (
    <>
      {performanceCard(false)}
      <FullscreenCard open={fullscreenOpen} onOpenChange={setFullscreenOpen} label={t('overview.performanceChart')}>
        {performanceCard(true)}
      </FullscreenCard>
    </>
  );
}
