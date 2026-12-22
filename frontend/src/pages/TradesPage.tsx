import { useCallback } from 'react';
import { Clock, Layers, Target, TrendingUp } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { IS_DEMO_MODE } from '@/api/client';
import {
  TRADE_SORT_FIELDS,
  type TradeLots,
  type TradeResultFilter,
  type TradeSortField,
  type TradeStatusFilter,
  type TradeWarning,
} from '@/api/types';
import { GroupByPicker } from '@/components/domain/GroupByPicker';
import { KpiCard } from '@/components/domain/KpiCard';
import { TradesTable } from '@/components/domain/TradesTable';
import { tradeResultFilter, tradeSortOptions, tradeStatusFilter } from '@/components/domain/tradeSort';
import { Page, PageSection } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { Notice } from '@/components/ui/Notice';
import { ListSkeleton, QueryState } from '@/components/ui/QueryState';
import { FilterGroup, ListHeader } from '@/components/ui/ListHeader';
import { useCategoryOptions } from '@/hooks/useCategoryOptions';
import { useDebounced } from '@/hooks/useDebounced';
import { useLinkParams } from '@/hooks/useLinkParams';
import { isOneOf, isString, usePersistentState } from '@/hooks/usePersistentState';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useOverviewQuery, useTradesQuery } from '@/hooks/useQueries';
import { useSortState } from '@/hooks/useSort';
import { timeframeStart, todayIsoDate } from '@/lib/dates';
import { formatCurrency, formatDurationDays, formatPercent } from '@/lib/format';

const RESULT_FILTERS: readonly TradeResultFilter[] = ['all', 'profit', 'loss'];
const LOTS: readonly TradeLots[] = ['combined', 'separate'];
/** PP defines the turnover rate for a period; the trades list has none, a year is what the rate is usually quoted for. */
const lastYear = () => ({ from: timeframeStart('1Y') ?? todayIsoDate(), to: todayIsoDate() });
const STATUS_FILTERS: readonly TradeStatusFilter[] = ['all', 'open', 'closed'];

const BY_SECURITY = 'security';
const SEARCH_DELAY_MS = 250;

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

/** What a link here hands over: open or closed trades. */
const LINK_PARAMS = ['status'];

export function TradesPage() {
  const { t } = useTranslation();
  const { currency, locale, filter } = usePortfolio();

  const [status, setStatus] = usePersistentState<TradeStatusFilter>('folio.trades.status', 'all', {
    isValid: isOneOf(STATUS_FILTERS),
  });
  const applyLink = useCallback(
    (params: URLSearchParams) => setStatus(STATUS_FILTERS.find((s) => s === params.get('status')) ?? 'all'),
    [setStatus],
  );
  useLinkParams(LINK_PARAMS, applyLink);
  const [search, setSearch] = usePersistentState('folio.trades.search', '', { isValid: isString });
  const sort = useSortState<TradeSortField>({
    fields: TRADE_SORT_FIELDS,
    initial: 'entryDate',
    ascending: ['security'],
    persistKey: 'folio.trades.sort',
  });

  const [result, setResult] = usePersistentState<TradeResultFilter>('folio.trades.result', 'all', {
    isValid: isOneOf(RESULT_FILTERS),
  });
  const [storedLots, setLots] = usePersistentState<TradeLots>('folio.trades.lots', 'combined', { isValid: isOneOf(LOTS) });
  const [storedGroupBy, setGroupBy] = usePersistentState<string | null>('folio.trades.groupBy', null, {
    storage: 'local',
    isValid: (v) => v === null || isString(v),
  });
  const { tree, isPending: taxonomiesPending } = useCategoryOptions();
  const groupings = [{ id: BY_SECURITY, name: t('trades.security') }, ...tree.map((tax) => ({ id: tax.key, name: tax.name }))];
  // A classification can be gone, or belong to another file. The demo's fixed answers have no groups and lots.
  const groupBy = !IS_DEMO_MODE && groupings.some((g) => g.id === storedGroupBy) ? storedGroupBy : null;
  const lots = IS_DEMO_MODE ? 'combined' : storedLots;
  const settledSearch = useDebounced(search.trim(), SEARCH_DELAY_MS);

  const tradesQuery = useTradesQuery(
    {
      status,
      result,
      search: settledSearch || undefined,
      lots,
      groupBy: groupBy ?? undefined,
      sortBy: sort.sortBy,
      sortDir: sort.sortDir,
    },
    // Whether the stored classification still exists shows once the classifications are there.
    storedGroupBy === null || storedGroupBy === BY_SECURITY || !taxonomiesPending,
  );
  const data = tradesQuery.data;
  const activeCurrency = data?.currency ?? currency;
  const turnoverRate = useOverviewQuery(lastYear()).data?.kpis.turnoverRate;

  const isInitialLoading = !data && tradesQuery.isPending;
  const summary = data?.summary;

  return (
    <Page>
      <PageHeader
        title={t('trades.title')}
        actions={
          !IS_DEMO_MODE && <GroupByPicker value={groupBy} onChange={setGroupBy} options={groupings} />
        }
      />

      <section
        aria-label={t('trades.title')}
        className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-border border-b border-border md:bg-transparent md:border-none md:gap-4"
      >
        <KpiCard
          label={t('trades.totalPnl')}
          explains={['averageTradeReturn']}
          value={formatCurrency(summary?.totalProfitLoss, activeCurrency, locale, { signed: true })}
          subValue={
            summary?.averageReturnPct !== null && summary?.averageReturnPct !== undefined
              ? // The total and the average can point in opposite directions, so the text says why.
                t(summary.averageReturnPct * summary.totalProfitLoss < 0 ? 'trades.averageDiffers' : 'trades.average', {
                  value: formatPercent(summary.averageReturnPct, locale, { signed: true, isRatio: true }),
                })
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
          explains={['averageHoldingPeriod', 'turnoverRate']}
          value={formatDurationDays(summary?.averageHoldingPeriodDays, locale)}
          subValue={
            turnoverRate === null || turnoverRate === undefined
              ? undefined
              : t('trades.turnover', { rate: formatPercent(turnoverRate, locale, { isRatio: true, fractionDigits: 1 }) })
          }
          icon={<Clock className="h-4 w-4" />}
          loading={isInitialLoading}
        />
      </section>

      <TradeWarnings warnings={data?.warnings ?? []} />

      <PageSection>
        <ListHeader
          summary={
            data &&
            (data.trades.length === data.unfilteredTrades
              ? t('trades.count', { count: data.trades.length })
              : t('list.ofTotal', { shown: data.trades.length, total: data.unfilteredTrades }))
          }
          search={{ value: search, onChange: setSearch, placeholder: t('trades.searchPlaceholder') }}
          sort={{ state: sort, options: tradeSortOptions(t) }}
          filter={{
            activeCount: [status !== 'all', result !== 'all', lots !== 'combined'].filter(Boolean).length,
            onReset: () => {
              setStatus('all');
              setResult('all');
              setLots('combined');
            },
            children: (
              <>
                <FilterGroup label={t('trades.status')} multiple {...tradeStatusFilter(t, status, setStatus)} />
                <FilterGroup label={t('trades.result')} multiple {...tradeResultFilter(t, result, setResult)} />
                {!IS_DEMO_MODE && (
                  <FilterGroup
                    label={t('trades.lots')}
                    value={lots}
                    onChange={setLots}
                    chips={[
                      { value: 'combined', label: t('trades.lotsCombined') },
                      { value: 'separate', label: t('trades.lotsSeparate') },
                    ]}
                  />
                )}
              </>
            ),
          }}
        />
        <QueryState query={tradesQuery} loading={<ListSkeleton className="p-3.5 md:p-0" />}>
          {(shown) => (
            <TradesTable
              trades={shown.trades}
              groups={shown.groups}
              currency={activeCurrency}
              sort={sort}
              borderedTop={false}
              emptyTitle={t(settledSearch || status !== 'all' || result !== 'all' || filter !== 'all' ? 'trades.empty' : 'trades.none')}
            />
          )}
        </QueryState>
      </PageSection>
    </Page>
  );
}
