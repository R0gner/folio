import { ListOrdered } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { HoldingRows } from '@/components/domain/HoldingRows';
import { EmptyState, ListSkeleton } from '@/components/ui/QueryState';
import { pastPeriodEnd, usePortfolio } from '@/hooks/usePortfolioContext';
import { useHoldingsQuery } from '@/hooks/useQueries';
import { selectValue, type WidgetContentProps, type WidgetDefinition } from './widget';
import { WidgetHeader } from './WidgetHeader';

const OPTIONS: WidgetDefinition['options'] = [
  {
    kind: 'select',
    key: 'count',
    labelKey: 'dashboards.options.count',
    choices: [3, 5, 10].map((count) => ({ value: String(count), labelKey: 'dashboards.options.positions', count })),
    fallback: '5',
  },
];

function useReport() {
  return useHoldingsQuery({ to: pastPeriodEnd(usePortfolio().dateRange) });
}

function HoldingsContent({ options, title, aside }: WidgetContentProps) {
  const { t } = useTranslation();
  const { filter } = usePortfolio();
  const { data } = useReport();
  const count = Number(selectValue({ options: OPTIONS }, options, 'count'));
  return (
    <>
      <WidgetHeader title={title} aside={aside} />
      <div className="pb-1 md:px-5 md:pb-3">
        {!data ? (
          <ListSkeleton rows={count} className="px-3.5 md:px-0" />
        ) : data.holdings.length === 0 ? (
          <EmptyState title={t(filter !== 'all' ? 'holdings.empty' : 'holdings.none')} />
        ) : (
          <HoldingRows holdings={data.holdings.slice(0, count)} currency={data.currency} />
        )}
      </div>
    </>
  );
}

export const holdingsWidget: WidgetDefinition = {
  icon: ListOrdered,
  group: 'holdings',
  widths: [4, 6, 8, 12],
  defaultWidth: 6,
  options: OPTIONS,
  placeholderClassName: 'min-h-[340px]',
  moreTo: '/holdings',
  useReport,
  Content: HoldingsContent,
};
