import { ChartColumn } from 'lucide-react';
import { EarningsChart, EarningsLegend } from '@/components/domain/EarningsChartSection';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useDividendsQuery } from '@/hooks/useQueries';
import { selectValue, type WidgetContentProps, type WidgetDefinition } from './widget';
import { WidgetHeader } from './WidgetHeader';

const OPTIONS: WidgetDefinition['options'] = [
  {
    kind: 'select',
    key: 'per',
    labelKey: 'dashboards.options.per',
    choices: ['monthly', 'quarterly', 'annual'].map((value) => ({ value, labelKey: `dividends.${value}` })),
    fallback: 'monthly',
  },
];

function useReport() {
  return useDividendsQuery(usePortfolio().dateRange);
}

function EarningsChartContent({ options, title, aside }: WidgetContentProps) {
  return (
    <>
      <WidgetHeader title={title} aside={aside} />
      <div className="px-3.5 pb-3 md:px-5">
        <EarningsLegend />
      </div>
      <EarningsChart mode={selectValue({ options: OPTIONS }, options, 'per') as 'monthly' | 'quarterly' | 'annual'} />
    </>
  );
}

export const earningsChartWidget: WidgetDefinition = {
  icon: ChartColumn,
  group: 'charts',
  widths: [6, 8, 12],
  defaultWidth: 12,
  options: OPTIONS,
  placeholderClassName: 'min-h-[340px] sm:min-h-[390px]',
  moreTo: '/dividends',
  useReport,
  Content: EarningsChartContent,
};
