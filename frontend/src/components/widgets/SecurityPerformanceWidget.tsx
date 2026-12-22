import { Table2 } from 'lucide-react';
import type { CostMethod } from '@/api/types';
import { SecurityPerformanceTable } from '@/components/domain/SecurityPerformance';
import { useSecurityPerformanceQuery } from '@/hooks/useQueries';
import { PERFORMANCE_PATH } from '@/lib/routes';
import { selectValue, type WidgetContentProps, type WidgetDefinition, type WidgetOptions } from './widget';
import { WidgetHeader } from './WidgetHeader';

const OPTIONS: WidgetDefinition['options'] = [
  {
    kind: 'select',
    key: 'count',
    labelKey: 'dashboards.options.count',
    choices: [5, 10, 25].map((count) => ({ value: String(count), labelKey: 'dashboards.options.securities', count })),
    fallback: '10',
  },
  {
    kind: 'select',
    key: 'costMethod',
    labelKey: 'dashboards.options.costMethod',
    choices: [
      { value: 'fifo', labelKey: 'performance.costMethodFifo' },
      { value: 'moving_average', labelKey: 'performance.costMethodMovingAvg' },
    ],
    fallback: 'fifo',
  },
];

const costMethodOf = (options: WidgetOptions) => selectValue({ options: OPTIONS }, options, 'costMethod') as CostMethod;

function useReport(options: WidgetOptions) {
  return useSecurityPerformanceQuery(costMethodOf(options));
}

function SecurityPerformanceWidgetContent({ options, title, aside }: WidgetContentProps) {
  const count = Number(selectValue({ options: OPTIONS }, options, 'count'));
  const costMethod = costMethodOf(options);
  return (
    <>
      <WidgetHeader title={title} aside={aside} />
      <SecurityPerformanceTable limit={count} costMethod={costMethod} />
    </>
  );
}

export const securityPerformanceWidget: WidgetDefinition = {
  icon: Table2,
  group: 'performance',
  widths: [6, 8, 12],
  defaultWidth: 12,
  wide: true,
  options: OPTIONS,
  figures: (options) => ['securityGain', 'ttwror', 'irr', costMethodOf(options) === 'fifo' ? 'costFifo' : 'costMovingAverage', 'dividendYield'],
  ofSecurity: true,
  placeholderClassName: 'min-h-[340px]',
  moreTo: PERFORMANCE_PATH,
  useReport,
  Content: SecurityPerformanceWidgetContent,
};
