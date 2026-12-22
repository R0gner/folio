import { Coins } from 'lucide-react';
import { EarningsBySecurity } from '@/components/domain/EarningsBySecuritySection';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useDividendsQuery } from '@/hooks/useQueries';
import { selectValue, type WidgetContentProps, type WidgetDefinition } from './widget';
import { WidgetHeader } from './WidgetHeader';

const OPTIONS: WidgetDefinition['options'] = [
  {
    kind: 'select',
    key: 'count',
    labelKey: 'dashboards.options.count',
    choices: [5, 10, 25].map((count) => ({ value: String(count), labelKey: 'dashboards.options.securities', count })),
    fallback: '5',
  },
];

function useReport() {
  return useDividendsQuery(usePortfolio().dateRange);
}

function EarningsListContent({ options, title, aside }: WidgetContentProps) {
  return (
    <>
      <WidgetHeader title={title} aside={aside} />
      <EarningsBySecurity limit={Number(selectValue({ options: OPTIONS }, options, 'count'))} />
    </>
  );
}

export const earningsListWidget: WidgetDefinition = {
  icon: Coins,
  group: 'earnings',
  widths: [6, 8, 12],
  defaultWidth: 6,
  options: OPTIONS,
  placeholderClassName: 'min-h-[300px]',
  moreTo: '/dividends',
  useReport,
  Content: EarningsListContent,
};
