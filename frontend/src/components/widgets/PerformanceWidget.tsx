import { useMemo } from 'react';
import { ChartLine } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getChartThemeTokens } from '@/components/charts/chartTheme';
import { PerformanceChart } from '@/components/charts/PerformanceChart';
import { BenchmarkChips } from '@/components/domain/BenchmarkChips';
import { benchmarkView } from '@/components/domain/benchmarkView';
import { EmptyState } from '@/components/ui/QueryState';
import { Skeleton } from '@/components/ui/Skeleton';
import { comparedSecurities } from '@/hooks/useBenchmarks';
import { useLiveSecurities } from '@/hooks/useLive';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useBenchmarksQuery, usePerformanceQuery } from '@/hooks/useQueries';
import { useFilterName } from '@/hooks/useScopeOptions';
import { assignSlots } from '@/lib/benchmarks';
import { hasPerformance } from '@/lib/performance';
import { PERFORMANCE_PATH } from '@/lib/routes';
import { selectValue, type WidgetContentProps, type WidgetDefinition, type WidgetOptions } from './widget';
import { WidgetHeader } from './WidgetHeader';

const OPTIONS: WidgetDefinition['options'] = [
  {
    kind: 'select',
    key: 'mode',
    labelKey: 'dashboards.options.mode',
    choices: [
      { value: 'value', labelKey: 'overview.performanceModeValue' },
      { value: 'percent', labelKey: 'overview.performanceModePercent' },
      { value: 'compare', labelKey: 'dashboards.options.compare' },
    ],
    fallback: 'value',
  },
];

const modeOf = (options: WidgetOptions) => selectValue({ options: OPTIONS }, options, 'mode') as 'value' | 'percent' | 'compare';

/** The performance, with what is chosen on the overview where the tile compares. */
function useComparedPerformance(options: WidgetOptions) {
  const chosen = useBenchmarksQuery().data?.benchmarks;
  return usePerformanceQuery(modeOf(options) === 'compare' ? chosen?.map((b) => b.id) : undefined);
}

function PerformanceContent({ options, title, aside }: WidgetContentProps) {
  const { t } = useTranslation();
  const { theme } = usePortfolio();
  const { data } = useComparedPerformance(options);
  const mode = modeOf(options);
  const filterName = useFilterName();
  const chosen = useBenchmarksQuery().data?.benchmarks;
  const comparing = mode === 'compare' && Boolean(chosen?.length);
  useLiveSecurities(comparing && chosen ? comparedSecurities(chosen) : []);
  const { lines, chips } = useMemo(
    () => benchmarkView(data, chosen ?? [], assignSlots((chosen ?? []).map((b) => b.id)), t),
    [data, chosen, t],
  );
  return (
    <>
      <WidgetHeader title={title} aside={aside} />
      {comparing && (
        <BenchmarkChips portfolio={{ name: filterName, color: getChartThemeTokens(theme).accent, value: data?.kpis.ttwror }} benchmarks={chips} />
      )}
      {mode === 'compare' && chosen?.length === 0 && (
        <p className="px-3.5 pb-1.5 text-xs text-fg-muted md:px-5">{t('dashboards.compareNone')}</p>
      )}
      {/* The chart takes the height of the row, which a taller neighbour may set. */}
      <div className="relative mx-1 mb-2 min-h-[235px] flex-1 md:mx-4 md:mb-3 md:min-h-[280px]">
        <div className="absolute inset-0">
          {!data ? (
            <Skeleton className="h-full w-full" />
          ) : !hasPerformance(data.series) ? (
            <EmptyState title={t('overview.noData')} />
          ) : (
            <PerformanceChart
              series={data.series}
              cashflows={data.cashflows}
              mode={mode === 'value' ? 'value' : 'percent'}
              portfolioName={filterName}
              benchmarks={comparing ? lines : undefined}
              currency={data.currency}
              className="h-full w-full"
            />
          )}
        </div>
      </div>
    </>
  );
}

export const performanceWidget: WidgetDefinition = {
  icon: ChartLine,
  group: 'performance',
  widths: [6, 8, 12],
  defaultWidth: 12,
  options: OPTIONS,
  figures: (options) => (modeOf(options) === 'value' ? [] : ['ttwror']),
  placeholderClassName: 'min-h-[292px] md:min-h-[342px]',
  moreTo: PERFORMANCE_PATH,
  useReport: useComparedPerformance,
  Content: PerformanceContent,
};
