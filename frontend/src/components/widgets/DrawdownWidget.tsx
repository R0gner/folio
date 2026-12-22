import { TrendingDown } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { DrawdownChart } from '@/components/charts/DrawdownChart';
import { ShowMaxPerformance } from '@/components/domain/ShowMax';
import { EmptyState } from '@/components/ui/QueryState';
import { Skeleton } from '@/components/ui/Skeleton';
import { useRiskQuery } from '@/hooks/useQueries';
import { PERFORMANCE_PATH } from '@/lib/routes';
import type { WidgetContentProps, WidgetDefinition } from './widget';
import { WidgetHeader } from './WidgetHeader';

const useDrawdown = () => useRiskQuery();

function DrawdownContent({ title, aside }: WidgetContentProps) {
  const { t } = useTranslation();
  const { data } = useDrawdown();
  return (
    <>
      <WidgetHeader title={title} aside={aside} />
      {/* The chart takes the height of the row, which a taller neighbour may set. */}
      <div className="relative mx-1 mb-2 min-h-[200px] flex-1 md:mx-4 md:mb-3 md:min-h-[240px]">
        <div className="absolute inset-0">
          {!data ? (
            <Skeleton className="h-full w-full" />
          ) : data.series.length === 0 ? (
            <EmptyState title={t('performance.monthlyEmpty')} action={<ShowMaxPerformance />} />
          ) : (
            <DrawdownChart series={data.series} className="h-full w-full" />
          )}
        </div>
      </div>
    </>
  );
}

export const drawdownWidget: WidgetDefinition = {
  icon: TrendingDown,
  group: 'performance',
  widths: [6, 8, 12],
  defaultWidth: 12,
  options: [],
  figures: () => ['maxDrawdown'],
  placeholderClassName: 'min-h-[256px] md:min-h-[300px]',
  moreTo: PERFORMANCE_PATH,
  useReport: useDrawdown,
  Content: DrawdownContent,
};
