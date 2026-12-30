import { useMemo, useState } from 'react';
import { Maximize2, Minimize2, Plus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router-dom';
import { IS_DEMO_MODE } from '@/api/client';
import { FullscreenCard } from '@/components/charts/FullscreenCard';
import { PerformanceChart } from '@/components/charts/PerformanceChart';
import { getChartThemeTokens } from '@/components/charts/chartTheme';
import { BenchmarkChips } from '@/components/domain/BenchmarkChips';
import { NoPerformance } from '@/components/domain/ShowMax';
import { benchmarkView } from '@/components/domain/benchmarkView';
import { ComparisonPickerSheet } from '@/components/domain/ComparisonPicker';
import { PortfolioDayCurve } from '@/components/domain/DayPanel';
import { TimeframeBar } from '@/components/domain/TimeframeBar';
import { overviewShareModel } from '@/components/share/overviewShareModel';
import { Button } from '@/components/ui/Button';
import { MutationError, QueryError } from '@/components/ui/QueryState';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { Skeleton } from '@/components/ui/Skeleton';
import { comparedSecurities, useBenchmarks } from '@/hooks/useBenchmarks';
import { usePortfolioDay } from '@/hooks/useDayView';
import { useLiveSecurities } from '@/hooks/useLive';
import { usePickedSecurity } from '@/hooks/useNewSecurity';
import { useShareImage } from '@/hooks/usePageActions';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useOverviewQuery, usePerformanceQuery } from '@/hooks/useQueries';
import { useFilterName } from '@/hooks/useScopeOptions';
import { MAX_BENCHMARKS } from '@/lib/benchmarks';
import { cn } from '@/lib/cn';
import { hasPerformance } from '@/lib/performance';
import { shareSubtitle } from '@/lib/shareImage/subtitle';

/** Performance chart with its mode switch and timeframe bar: on the page and, the same, full screen. */
export function PerformancePanel() {
  const { t } = useTranslation();
  const { theme, locale, filter } = usePortfolio();
  const { pathname, search } = useLocation();
  const picked = usePickedSecurity(pathname + search);
  // Comparisons are returns, so choosing one leads to that view.
  const [chartMode, setChartMode] = useState<'percent' | 'value'>(picked ? 'percent' : 'value');
  const [pickerOpen, setPickerOpen] = useState(false);
  const comparison = useBenchmarks(picked);
  const filterName = useFilterName();
  const day = usePortfolioDay();
  const comparing = !day.active && chartMode === 'percent' && comparison.ids.length > 0;
  useLiveSecurities(comparing ? comparedSecurities(comparison.chosen) : []);
  const [fullscreenOpen, setFullscreenOpen] = useState(false);
  const performanceQuery = usePerformanceQuery(comparing ? comparison.ids : undefined, !day.active);
  const { chosen, slots } = comparison;
  const { lines, chips } = useMemo(
    () => benchmarkView(performanceQuery.data, chosen, slots, t),
    [performanceQuery.data, chosen, slots, t],
  );
  const report = useOverviewQuery().data;
  // A shared image shows a period, not a day.
  const performance = day.active ? undefined : performanceQuery.data;
  const shareModel = useMemo(
    () =>
      report && performance && hasPerformance(performance.series)
        ? overviewShareModel(
            {
              report,
              series: performance.series,
              mode: chartMode,
              subtitle: shareSubtitle({ from: performance.from, to: performance.to, filter }, t, locale),
              comparison: comparing ? { partial: filter !== 'all', portfolioColor: getChartThemeTokens(theme).accent, lines, chips } : undefined,
            },
            t,
          )
        : null,
    [report, performance, chartMode, filter, comparing, theme, lines, chips, t, locale],
  );
  useShareImage(shareModel);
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
        <div className="flex items-center gap-1">
          {!IS_DEMO_MODE && !day.active && (
            <Button
              variant="ghost"
              size="sm"
              disabled={comparison.full && chartMode === 'percent'}
              title={comparison.full && chartMode === 'percent' ? t('overview.compareLimit', { max: MAX_BENCHMARKS }) : undefined}
              // With no room for another one it leads to those there are.
              onClick={() => (comparison.full ? setChartMode('percent') : setPickerOpen(true))}
            >
              <Plus className="h-4 w-4" />
              {t('overview.compare')}
            </Button>
          )}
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
      </div>
      {comparison.mutation.isError && (
        <div className="px-3.5 py-1 md:px-5">
          <MutationError mutation={comparison.mutation} />
        </div>
      )}
      {comparing && (
        <BenchmarkChips
          portfolio={{ name: filterName, color: getChartThemeTokens(theme).accent, value: performanceQuery.data?.kpis.ttwror }}
          benchmarks={chips}
          onRemove={comparison.remove}
        />
      )}
      <div
        className={cn(
          'px-1 md:px-4 transition-opacity duration-150',
          full && 'flex-1 min-h-0 flex flex-col',
          !day.active && performanceQuery.isPlaceholderData ? 'opacity-80' : 'opacity-100',
        )}
      >
        {day.active ? (
          <PortfolioDayCurve view={day} mode={chartMode} className={full ? 'flex-1 min-h-0 w-full' : 'h-[235px] sm:h-[290px]'} />
        ) : performanceInitialLoading ? (
          <div className="px-2.5 py-2 md:px-0">
            <Skeleton className="h-[240px] w-full" />
          </div>
        ) : !performanceQuery.data && performanceQuery.isError ? (
          <QueryError query={performanceQuery} className="p-2.5 md:px-0" />
        ) : performanceQuery.data && hasPerformance(performanceQuery.data.series) ? (
          <PerformanceChart
            series={performanceQuery.data.series}
            cashflows={performanceQuery.data.cashflows}
            mode={chartMode}
            currency={performanceQuery.data.currency}
            portfolioName={filterName}
            benchmarks={comparing ? lines : undefined}
            className={full ? 'flex-1 min-h-0 w-full' : 'h-[235px] sm:h-[290px]'}
          />
        ) : (
          <NoPerformance />
        )}
      </div>
      {/* Timeframe pills belong to the chart: no divider, close under the axis */}
      <div className="px-2.5 pb-2 md:px-5 md:pb-3 flex justify-center md:justify-start">
        <TimeframeBar className="w-full md:w-auto" day={day} />
      </div>
    </>
  );

  return (
    <>
      {performanceCard(false)}
      <FullscreenCard open={fullscreenOpen} onOpenChange={setFullscreenOpen} label={t('overview.performanceChart')}>
        {performanceCard(true)}
      </FullscreenCard>
      {pickerOpen && (
        <ComparisonPickerSheet
          onOpenChange={setPickerOpen}
          chosen={comparison.ids}
          onPick={(benchmark) => {
            comparison.add(benchmark);
            setChartMode('percent');
            setPickerOpen(false);
          }}
          returnTo={pathname + search}
        />
      )}
    </>
  );
}
