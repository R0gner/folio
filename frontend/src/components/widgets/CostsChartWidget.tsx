import { Receipt } from 'lucide-react';
import { CostChart } from '@/components/domain/CostChartSection';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useCostsQuery } from '@/hooks/useQueries';
import { selectValue, type WidgetContentProps, type WidgetDefinition, type WidgetOptions } from './widget';
import { WidgetHeader } from './WidgetHeader';

const OPTIONS: WidgetDefinition['options'] = [
  {
    kind: 'select',
    key: 'kind',
    labelKey: 'dashboards.options.kind',
    choices: [
      { value: 'fees', labelKey: 'dividends.tabFees' },
      { value: 'taxes', labelKey: 'dividends.tabTaxes' },
    ],
    fallback: 'fees',
  },
  {
    kind: 'select',
    key: 'per',
    labelKey: 'dashboards.options.per',
    choices: ['monthly', 'quarterly', 'annual'].map((value) => ({ value, labelKey: `dividends.${value}` })),
    fallback: 'monthly',
  },
];

const kindOf = (options: WidgetOptions) => selectValue({ options: OPTIONS }, options, 'kind') as 'fees' | 'taxes';

function useReport(options: WidgetOptions) {
  return useCostsQuery(kindOf(options), usePortfolio().dateRange);
}

function CostsChartContent({ options, title, aside }: WidgetContentProps) {
  return (
    <>
      <WidgetHeader title={title} aside={aside} />
      <CostChart kind={kindOf(options)} mode={selectValue({ options: OPTIONS }, options, 'per') as 'monthly' | 'quarterly' | 'annual'} />
    </>
  );
}

export const costsChartWidget: WidgetDefinition = {
  icon: Receipt,
  group: 'earnings',
  widths: [6, 8, 12],
  defaultWidth: 6,
  options: OPTIONS,
  placeholderClassName: 'min-h-[310px] sm:min-h-[360px]',
  defaultTitle: (options, t) => t(kindOf(options) === 'fees' ? 'costs.feesChartTitle' : 'costs.taxesChartTitle'),
  useMoreTo: (options) => `/dividends?tab=${kindOf(options)}`,
  useReport,
  Content: CostsChartContent,
};
