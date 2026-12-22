import { Calculator } from 'lucide-react';
import { PerformanceCalculation } from '@/components/domain/PerformanceCalculation';
import { usePerformanceCalculationQuery } from '@/hooks/useQueries';
import { PERFORMANCE_PATH } from '@/lib/routes';
import type { WidgetContentProps, WidgetDefinition } from './widget';
import { WidgetHeader } from './WidgetHeader';

function CalculationContent({ title, aside }: WidgetContentProps) {
  return (
    <>
      <WidgetHeader title={title} aside={aside} />
      <PerformanceCalculation />
    </>
  );
}

export const calculationWidget: WidgetDefinition = {
  icon: Calculator,
  group: 'performance',
  widths: [4, 6, 8, 12],
  defaultWidth: 6,
  options: [],
  placeholderClassName: 'min-h-[500px]',
  moreTo: PERFORMANCE_PATH,
  useReport: usePerformanceCalculationQuery,
  Content: CalculationContent,
};
