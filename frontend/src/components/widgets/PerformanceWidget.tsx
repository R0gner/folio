import { ChartLine } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { PerformanceChart } from '@/components/charts/PerformanceChart';
import { EmptyState } from '@/components/ui/QueryState';
import { Skeleton } from '@/components/ui/Skeleton';
import { usePerformanceQuery } from '@/hooks/useQueries';
import { PERFORMANCE_PATH } from '@/lib/routes';
import { selectValue, type WidgetContentProps, type WidgetDefinition } from './widget';
import { WidgetHeader } from './WidgetHeader';

const OPTIONS: WidgetDefinition['options'] = [
  {
    kind: 'select',
    key: 'mode',
    labelKey: 'dashboards.options.mode',
    choices: [
      { value: 'value', labelKey: 'overview.performanceModeValue' },
      { value: 'percent', labelKey: 'overview.performanceModePercent' },
    ],
    fallback: 'value',
  },
];

function PerformanceContent({ options, title, aside }: WidgetContentProps) {
  const { t } = useTranslation();
  const { data } = usePerformanceQuery();
  return (
    <>
      <WidgetHeader title={title} aside={aside} />
      {/* The chart takes the height of the row, which a taller neighbour may set. */}
      <div className="relative mx-1 mb-2 min-h-[235px] flex-1 md:mx-4 md:mb-3 md:min-h-[280px]">
        <div className="absolute inset-0">
          {!data ? (
            <Skeleton className="h-full w-full" />
          ) : data.series.length === 0 ? (
            <EmptyState title={t('overview.noData')} />
          ) : (
            <PerformanceChart
              series={data.series}
              cashflows={data.cashflows}
              mode={selectValue({ options: OPTIONS }, options, 'mode') as 'value' | 'percent'}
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
  widths: [6, 8, 12],
  defaultWidth: 12,
  options: OPTIONS,
  placeholderClassName: 'min-h-[292px] md:min-h-[342px]',
  moreTo: PERFORMANCE_PATH,
  useReport: usePerformanceQuery,
  Content: PerformanceContent,
};
