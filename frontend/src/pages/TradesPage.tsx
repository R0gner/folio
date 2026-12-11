import { useMemo } from 'react';
import { Clock, Layers, Target, TrendingUp } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { TRADE_SORT_FIELDS, type TradeSortField, type TradeStatusFilter } from '@/api/types';
import { KpiCard } from '@/components/domain/KpiCard';
import { TradesTable } from '@/components/domain/TradesTable';
import { Page, PageSection } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { ListSkeleton, QueryState } from '@/components/ui/QueryState';
import { SearchInput } from '@/components/ui/SearchInput';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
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

export function TradesPage() {
  const { t } = useTranslation();
  const { currency, locale } = usePortfolio();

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
      <PageHeader
        title={t('trades.title')}
        subtitle={data && t('trades.count', { count: filteredTrades.length })}
        actions={
          <div className="flex flex-col sm:flex-row sm:items-center gap-2">
            <SegmentedControl
              value={status}
              onValueChange={setStatus}
              ariaLabel={t('trades.status')}
              className="self-start sm:self-auto"
              options={[
                { value: 'all', label: t('trades.statusAll') },
                { value: 'open', label: t('trades.statusOpen') },
                { value: 'closed', label: t('trades.statusClosed') },
              ]}
            />
            <SearchInput
              value={search}
              onValueChange={setSearch}
              label={t('trades.searchPlaceholder')}
              className="flex-1 sm:w-64"
            />
          </div>
        }
      />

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
          trend={summary?.winRate === null || summary?.winRate === undefined ? 'neutral' : summary.winRate >= 0.5 ? 'positive' : 'negative'}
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

      <QueryState query={tradesQuery} loading={<ListSkeleton className="p-3.5 md:p-0" />}>
        {() => (
          <PageSection>
            <TradesTable
              trades={filteredTrades}
              currency={activeCurrency}
              sort={sort}
              borderedTop={false}
              emptyTitle={t('trades.empty')}
            />
          </PageSection>
        )}
      </QueryState>
    </Page>
  );
}
