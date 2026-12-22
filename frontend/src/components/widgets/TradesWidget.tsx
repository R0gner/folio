import { TrendingUp } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { TradeItem } from '@/api/types';
import { SecurityRows } from '@/components/domain/SecurityRows';
import { EmptyState, ListSkeleton } from '@/components/ui/QueryState';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useTradesQuery } from '@/hooks/useQueries';
import { formatCurrency, formatDate } from '@/lib/format';
import { formatTradeDuration } from '@/lib/tradeDuration';
import { selectValue, type WidgetContentProps, type WidgetDefinition, type WidgetOptions } from './widget';
import { WidgetHeader } from './WidgetHeader';

const OPTIONS: WidgetDefinition['options'] = [
  {
    kind: 'select',
    key: 'status',
    labelKey: 'dashboards.options.kind',
    choices: ['closed', 'open'].map((value) => ({ value, labelKey: `dashboards.trades.${value}` })),
    fallback: 'closed',
  },
  {
    kind: 'select',
    key: 'count',
    labelKey: 'dashboards.options.count',
    choices: [3, 5, 10].map((count) => ({ value: String(count), labelKey: 'trades.count', count })),
    fallback: '5',
  },
];

const statusOf = (options: WidgetOptions) => selectValue({ options: OPTIONS }, options, 'status') as 'open' | 'closed';

/** Latest first: closed ones by their end, open ones by their start. */
function useReport(options: WidgetOptions) {
  const status = statusOf(options);
  return useTradesQuery({ status, sortBy: status === 'closed' ? 'exitDate' : 'entryDate', sortDir: 'desc' });
}

function TradesContent({ options, title, aside }: WidgetContentProps) {
  const { t } = useTranslation();
  const { locale, filter } = usePortfolio();
  const { data } = useReport(options);
  const count = Number(selectValue({ options: OPTIONS }, options, 'count'));
  const trades = data?.trades.slice(0, count) ?? [];
  /** The depot, where the tile shows trades of the same security from several. */
  const depotOf = ({ securityUuid, portfolioName }: TradeItem) =>
    trades.some((other) => other.securityUuid === securityUuid && other.portfolioName !== portfolioName) ? portfolioName : null;
  return (
    <>
      <WidgetHeader title={title} aside={aside} />
      <div className="pb-1 md:px-5 md:pb-3">
        {!data ? (
          <ListSkeleton rows={count} className="px-3.5 md:px-0" />
        ) : data.trades.length === 0 ? (
          <EmptyState title={t(filter === 'all' ? `dashboards.trades.none.${statusOf(options)}` : 'trades.empty')} />
        ) : (
          <SecurityRows
            tab="trades"
            rows={trades.map((trade) => ({
              key: trade.id,
              uuid: trade.securityUuid,
              name: trade.securityName,
              detail: [formatDate(trade.exitDate ?? trade.entryDate, locale, 'short'), depotOf(trade), formatTradeDuration(trade, locale)].filter(Boolean).join(' · '),
              value: formatCurrency(trade.profitLoss, trade.currency, locale, { signed: true }),
              change: trade.returnPct,
            }))}
          />
        )}
      </div>
    </>
  );
}

export const tradesWidget: WidgetDefinition = {
  icon: TrendingUp,
  group: 'performance',
  widths: [4, 6, 8, 12],
  defaultWidth: 6,
  options: OPTIONS,
  placeholderClassName: 'min-h-[340px]',
  defaultTitle: (options, t) => t(`dashboards.trades.${statusOf(options)}`),
  useMoreTo: (options) => `/trades?status=${statusOf(options)}`,
  unscoped: 'period',
  useReport,
  Content: TradesContent,
};
