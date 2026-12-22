import { useMemo } from 'react';
import { Eye } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { SecurityRows } from '@/components/domain/SecurityRows';
import { EmptyState, ListSkeleton } from '@/components/ui/QueryState';
import { useLiveSecurities, useQuoteTimes } from '@/hooks/useLive';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useWatchlistsQuery } from '@/hooks/useQueries';
import { formatDate, formatPrice } from '@/lib/format';
import { withParams } from '@/lib/tileLink';
import { selectValue, type WidgetContentProps, type WidgetDefinition } from './widget';
import { WidgetHeader } from './WidgetHeader';
import { WidgetMessage } from './WidgetMessage';

const OPTIONS: WidgetDefinition['options'] = [
  { kind: 'watchlist', key: 'watchlist', labelKey: 'dashboards.options.watchlist' },
  {
    kind: 'select',
    key: 'count',
    labelKey: 'dashboards.options.count',
    choices: [5, 10, 25].map((count) => ({ value: String(count), labelKey: 'dashboards.options.securities', count })),
    fallback: '5',
  },
];

function WatchlistContent({ options, title, named, aside }: WidgetContentProps) {
  const { t } = useTranslation();
  const { locale } = usePortfolio();
  const { data } = useWatchlistsQuery();
  const count = Number(selectValue({ options: OPTIONS }, options, 'count'));
  const list = options.watchlist ? data?.watchlists.find((w) => w.name === options.watchlist) : data?.watchlists[0];
  const shown = useMemo(() => list?.securities.slice(0, count) ?? [], [list, count]);
  useLiveSecurities(useMemo(() => shown.map((s) => s.uuid), [shown]));
  const quoteTimeOf = useQuoteTimes();
  return (
    <>
      <WidgetHeader title={named ? title : (list?.name ?? title)} aside={aside} />
      {!data ? (
        <ListSkeleton rows={count} className="px-3.5 pb-3.5 md:px-5" />
      ) : !list ? (
        <WidgetMessage action={options.watchlist ? undefined : null}>
          {t(options.watchlist ? 'dashboards.watchlistMissing' : 'watchlists.empty')}
        </WidgetMessage>
      ) : list.securities.length === 0 ? (
        <EmptyState title={t('dashboards.watchlistEmpty')} />
      ) : (
        <div className="pb-1 md:px-5 md:pb-3">
          <SecurityRows
            rows={shown.map((s) => ({
              uuid: s.uuid,
              name: s.name,
              detail: [s.ticker || s.isin, quoteTimeOf(s.uuid, s.latestPriceDate) ?? (s.latestPriceDate && formatDate(s.latestPriceDate, locale))].filter(Boolean).join(' · '),
              value: formatPrice(s.latestPrice, s.currency, locale),
              change: s.changePct,
            }))}
          />
        </div>
      )}
    </>
  );
}

export const watchlistWidget: WidgetDefinition = {
  icon: Eye,
  group: 'prices',
  widths: [4, 6, 8, 12],
  defaultWidth: 6,
  options: OPTIONS,
  placeholderClassName: 'min-h-[340px]',
  defaultTitle: (options, t) => options.watchlist || t('dashboards.widgets.watchlist.name'),
  useMoreTo: (options) => withParams('/watchlists', { list: options.watchlist }),
  unscoped: 'all',
  useReport: useWatchlistsQuery,
  Content: WatchlistContent,
};
