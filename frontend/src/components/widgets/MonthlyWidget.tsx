import { Grid3x3 } from 'lucide-react';
import { MonthlyReturns } from '@/components/domain/MonthlyReturns';
import { useMonthlyReturnsQuery } from '@/hooks/useQueries';
import { PERFORMANCE_PATH } from '@/lib/routes';
import type { WidgetContentProps, WidgetDefinition } from './widget';
import { WidgetHeader } from './WidgetHeader';

function MonthlyContent({ title, aside }: WidgetContentProps) {
  return (
    <>
      <WidgetHeader title={title} aside={aside} />
      <MonthlyReturns />
    </>
  );
}

export const monthlyWidget: WidgetDefinition = {
  icon: Grid3x3,
  group: 'performance',
  widths: [6, 8, 12],
  defaultWidth: 12,
  options: [],
  figures: () => ['ttwror'],
  placeholderClassName: 'min-h-[260px]',
  moreTo: PERFORMANCE_PATH,
  useReport: useMonthlyReturnsQuery,
  Content: MonthlyContent,
};
