import { ChartColumn } from 'lucide-react';
import {
  EarningsChart,
  EarningsComparison,
  EarningsComparisonLegend,
  EarningsLegend,
} from '@/components/domain/EarningsChartSection';
import { EARNINGS_VIEWS, useEarningsOf, type EarningsView } from '@/hooks/useEarningsOf';
import { selectValue, type WidgetContentProps, type WidgetDefinition, type WidgetOptions } from './widget';
import { WidgetHeader } from './WidgetHeader';

const OPTIONS: WidgetDefinition['options'] = [
  {
    kind: 'select',
    key: 'per',
    labelKey: 'dashboards.options.mode',
    choices: EARNINGS_VIEWS.map((value) => ({ value, labelKey: `dividends.${value}` })),
    fallback: 'monthly',
  },
];

const viewOf = (options: WidgetOptions) => selectValue({ options: OPTIONS }, options, 'per') as EarningsView;

function EarningsChartContent({ options, title, aside }: WidgetContentProps) {
  const view = viewOf(options);
  return (
    <>
      <WidgetHeader title={title} aside={aside} />
      <div className="px-3.5 pb-3 md:px-5">{view === 'compare' ? <EarningsComparisonLegend /> : <EarningsLegend />}</div>
      {view === 'compare' ? <EarningsComparison /> : <EarningsChart mode={view} />}
    </>
  );
}

export const earningsChartWidget: WidgetDefinition = {
  icon: ChartColumn,
  group: 'earnings',
  widths: [6, 8, 12],
  defaultWidth: 12,
  options: OPTIONS,
  placeholderClassName: 'min-h-[340px] sm:min-h-[390px]',
  defaultTitle: (options, t) => t(viewOf(options) === 'compare' ? 'dashboards.earningsCompared' : 'dashboards.widgets.earningsChart.name'),
  moreTo: '/dividends',
  useReport: (options) => useEarningsOf(viewOf(options)),
  Content: EarningsChartContent,
};
