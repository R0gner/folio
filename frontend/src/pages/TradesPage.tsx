import { useMemo } from 'react';
import { Clock, Layers, Target, TrendingUp } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { TRADE_SORT_FIELDS, type TradeSortField, type TradeStatusFilter, type TradeWarning } from '@/api/types';
import { KpiCard } from '@/components/domain/KpiCard';
import { TradesTable } from '@/components/domain/TradesTable';
import { tradeSortOptions, tradeStatusFilter } from '@/components/domain/tradeSort';
import { Page, PageSection } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { Notice } from '@/components/ui/Notice';
import { ListSkeleton, QueryState } from '@/components/ui/QueryState';
import { FilterGroup, ListHeader } from '@/components/ui/ListHeader';
import { isOneOf, isString, usePersistentState } from '@/hooks/usePersistentState';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useTradesQuery } from '@/hooks/useQueries';
import { useScrollRestoration } from '@/hooks/useScrollRestoration';
import { useSortState } from '@/hooks/useSort';
import { formatCurrency, formatDurationDays, formatPercent } from '@/lib/format';

const STATUS_FILTERS: readonly TradeStatusFilter[] = ['all', 'open', 'closed'];

function trend(value: number | null | undefined, threshold = 0): 'positive' | 'negative' | 'neutral' {
  if (value === null || value === undefined) return 'neutral';
  return value > threshold ? 'positive' : value < threshold ? 'negative' : 'neutral';
}

/** Securities PP's trade collector gave up on (sold or transferred out more than held): their trades are missing. */
function TradeWarnings({ warnings }: { warnings: TradeWarning[] }) {
  const { t } = useTranslation();
  if (warnings.length === 0) return null;
  return (
    <Notice tone="warning" className="mx-3.5 mt-3 md:mx-0 md:mt-0">
      <span className="block font-semibold">{t('trades.incomplete')}</span>
      {warnings.map((w) => (
        <span key={w.securityUuid} className="block">
          {w.securityName}: {t(w.reason.endsWith('_TRANSFER') ? 'trades.transferWithoutHoldings' : 'trades.sellWithoutHoldings')}
        </span>
      ))}
    </Notice>
  );
}

export function TradesPage() {
  const { t } = useTranslation();
  const { currency, locale, filter } = usePortfolio();

  const [status, setStatus] = usePersistentState<TradeStatusFilter>('folio.trades.status', 'all', {
    isValid: isOneOf(STATUS_FILTERS),
  });
  const [search, setSearch] = usePersistentState('folio.trades.search', '', { isValid: isString });
  const sort = useSortState<TradeSortField>({
    fields: TRADE_SORT_FIELDS,
    initial: 'entryDate',
    ascending: ['security'],
    persistKey: 'folio.trades.sort',
  });

  const tradesQuery = useTradesQuery({ status, sortBy: sort.sortBy, sortDir: sort.sortDir });
  const data = tradesQuery.data;
  const activeCurrency = data?.currency ?? currency;
  useScrollRestoration(Boolean(data));

  const filteredTrades = useMemo(() => {
    const list = data?.trades ?? [];
    const q = search.trim().toLowerCase();
    if (!q) return list;
    return list.filter((tr) =>
      [tr.securityName, tr.ticker, tr.portfolioName].some((field) => field?.toLowerCase().includes(q)),
    );
  }, [data?.trades, search]);

  const isInitialLoading = !data && tradesQuery.isPending;
  const summary = data?.summary;

  return (
    <Page>
      <PageHeader title={t('trades.title')} />

      <section
        aria-label={t('trades.title')}
        className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-border border-b border-border md:bg-transparent md:border-none md:gap-4"
      >
        <KpiCard
          label={t('trades.totalPnl')}
          value={formatCurrency(summary?.totalProfitLoss, activeCurrency, locale, { signed: true })}
          subValue={
            summary?.averageReturnPct !== null && summary?.averageReturnPct !== undefined
              ? `Ø ${formatPercent(summary.averageReturnPct, locale, { signed: true, isRatio: true })}`
              : undefined
          }
          trend={trend(summary?.totalProfitLoss)}
          icon={<TrendingUp className="h-4 w-4" />}
          loading={isInitialLoading}
        />
        <KpiCard
          label={t('trades.openClosed')}
          value={summary ? `${summary.openTrades} / ${summary.closedTrades}` : '—'}
          subValue={summary ? t('trades.count', { count: summary.totalTrades }) : undefined}
          icon={<Layers className="h-4 w-4" />}
          loading={isInitialLoading}
        />
        <KpiCard
          label={t('trades.winRate')}
          value={formatPercent(summary?.winRate, locale, { isRatio: true, fractionDigits: 1 })}
          subValue={
            summary ? t('trades.winLoss', { wins: summary.winningTrades, losses: summary.losingTrades }) : undefined
          }
          trend={
            summary?.winRate === null || summary?.winRate === undefined
              ? 'neutral'
              : summary.winRate >= 0.5
                ? 'positive'
                : 'negative'
          }
          icon={<Target className="h-4 w-4" />}
          loading={isInitialLoading}
        />
        <KpiCard
          label={t('trades.avgDuration')}
          value={formatDurationDays(summary?.averageHoldingPeriodDays, locale)}
          icon={<Clock className="h-4 w-4" />}
          loading={isInitialLoading}
        />
      </section>

      <TradeWarnings warnings={data?.warnings ?? []} />

      <PageSection>
        <ListHeader
          summary={
            data &&
            (filteredTrades.length === data.trades.length
              ? t('trades.count', { count: data.trades.length })
              : t('list.ofTotal', { shown: filteredTrades.length, total: data.trades.length }))
          }
          search={{ value: search, onChange: setSearch, placeholder: t('trades.searchPlaceholder') }}
          sort={{ state: sort, options: tradeSortOptions(t) }}
          filter={{
            activeCount: status === 'all' ? 0 : 1,
            onReset: () => setStatus('all'),
            children: <FilterGroup label={t('trades.status')} multiple {...tradeStatusFilter(t, status, setStatus)} />,
          }}
        />
        <QueryState query={tradesQuery} loading={<ListSkeleton className="p-3.5 md:p-0" />}>
          {() => (
            <TradesTable
              trades={filteredTrades}
              currency={activeCurrency}
              sort={sort}
              borderedTop={false}
              emptyTitle={t(search.trim() || status !== 'all' || filter !== 'all' ? 'trades.empty' : 'trades.none')}
            />
          )}
        </QueryState>
      </PageSection>
    </Page>
  );
}
