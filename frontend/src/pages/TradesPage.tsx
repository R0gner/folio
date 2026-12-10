import { useEffect, useMemo, useState } from 'react';
import { Clock, Layers, Search, Target, TrendingUp } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { TradeSortField, TradeStatusFilter } from '@/api/types';
import { KpiCard } from '@/components/domain/KpiCard';
import { EmptyState, ErrorBanner } from '@/components/domain/StateFeedback';
import { TradesTable } from '@/components/domain/TradesTable';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { Skeleton } from '@/components/ui/Skeleton';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useTradesQuery } from '@/hooks/useQueries';
import { saveRouteScroll, useScrollRestoration } from '@/hooks/useScrollRestoration';
import { formatCurrency, formatDurationDays, formatPercent } from '@/lib/format';

const TRADES_STATE_KEY = 'folio.tradesState.v1';

interface PersistedTradesState {
  status: TradeStatusFilter;
  search: string;
  sortBy: TradeSortField;
  sortDir: 'asc' | 'desc';
}

function loadTradesState(): PersistedTradesState {
  try {
    const raw = sessionStorage.getItem(TRADES_STATE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PersistedTradesState>;
      return {
        status:
          parsed.status === 'open' || parsed.status === 'closed' ? parsed.status : 'all',
        search: typeof parsed.search === 'string' ? parsed.search : '',
        sortBy: typeof parsed.sortBy === 'string' ? (parsed.sortBy as TradeSortField) : 'entryDate',
        sortDir: parsed.sortDir === 'asc' ? 'asc' : 'desc',
      };
    }
  } catch {
    // ignore
  }
  return { status: 'all', search: '', sortBy: 'entryDate', sortDir: 'desc' };
}

export function TradesPage() {
  const { t } = useTranslation();
  const { currency, locale } = usePortfolio();

  const initial = useMemo(() => loadTradesState(), []);
  const [status, setStatus] = useState<TradeStatusFilter>(initial.status);
  const [search, setSearch] = useState(initial.search);
  const [sortBy, setSortBy] = useState<TradeSortField>(initial.sortBy);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>(initial.sortDir);

  useEffect(() => {
    try {
      sessionStorage.setItem(
        TRADES_STATE_KEY,
        JSON.stringify({ status, search, sortBy, sortDir }),
      );
    } catch {
      // ignore
    }
  }, [status, search, sortBy, sortDir]);

  const tradesQuery = useTradesQuery({ status, sortBy, sortDir });
  const data = tradesQuery.data;
  const activeCurrency = data?.currency ?? currency;

  useScrollRestoration(Boolean(data));

  const filteredTrades = useMemo(() => {
    const list = data?.trades ?? [];
    const q = search.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (tr) =>
        tr.securityName.toLowerCase().includes(q) ||
        (tr.ticker?.toLowerCase().includes(q) ?? false) ||
        (tr.portfolioName?.toLowerCase().includes(q) ?? false),
    );
  }, [data?.trades, search]);

  if (tradesQuery.isError) {
    return (
      <div className="p-3.5 md:p-0">
        <ErrorBanner
          message={tradesQuery.error instanceof Error ? tradesQuery.error.message : undefined}
          onRetry={() => void tradesQuery.refetch()}
        />
      </div>
    );
  }

  const isInitialLoading = !data && tradesQuery.isPending;
  const summary = data?.summary;

  return (
    <div className="space-y-0 md:space-y-5">
      {/* Header + Filter Controls */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5 px-3.5 py-3 md:p-0 border-b border-border md:border-none bg-surface md:bg-transparent">
        <div>
          <h1 className="hidden md:block text-xl font-semibold tracking-tight text-fg">
            {t('trades.title')}
          </h1>
          {data && (
            <p className="text-xs text-fg-muted md:mt-0.5 tabular-nums">
              {t('trades.count', { count: filteredTrades.length })}
            </p>
          )}
        </div>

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

          <div className="relative flex-1 sm:w-64">
            <Search className="h-4 w-4 text-fg-subtle absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <Input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t('trades.searchPlaceholder')}
              aria-label={t('trades.searchPlaceholder')}
              className="pl-9 h-10 md:h-9"
            />
          </div>
        </div>
      </div>

      {/* Compact KPI Summary Strip */}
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
          trend={
            summary
              ? summary.totalProfitLoss > 0
                ? 'positive'
                : summary.totalProfitLoss < 0
                  ? 'negative'
                  : 'neutral'
              : 'neutral'
          }
          icon={<TrendingUp className="h-4 w-4" />}
          loading={isInitialLoading}
        />
        <KpiCard
          label={t('trades.openClosed')}
          value={summary ? `${summary.openTrades} / ${summary.closedTrades}` : '—'}
          subValue={
            summary ? t('trades.count', { count: summary.totalTrades }) : undefined
          }
          icon={<Layers className="h-4 w-4" />}
          loading={isInitialLoading}
        />
        <KpiCard
          label={t('trades.winRate')}
          value={formatPercent(summary?.winRate, locale, { isRatio: true, fractionDigits: 1 })}
          subValue={
            summary
              ? t('trades.winLoss', {
                  wins: summary.winningTrades,
                  losses: summary.losingTrades,
                })
              : undefined
          }
          trend={
            summary?.winRate !== null && summary?.winRate !== undefined
              ? summary.winRate >= 0.5
                ? 'positive'
                : 'negative'
              : 'neutral'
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

      {isInitialLoading ? (
        <div className="space-y-2 p-3.5 md:p-0">
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      ) : filteredTrades.length === 0 ? (
        <Card bleed className="border-t-0 md:border-t">
          <EmptyState title={t('trades.empty')} />
        </Card>
      ) : (
        <Card bleed className="border-t-0 md:border-t overflow-hidden">
          <TradesTable
            trades={filteredTrades}
            currency={activeCurrency}
            showSecurity
            borderedTop={false}
            sortBy={sortBy}
            sortDir={sortDir}
            onSortChange={(field, dir) => {
              setSortBy(field);
              setSortDir(dir);
            }}
            fromTab="/trades"
            onBeforeNavigate={() => saveRouteScroll('/trades')}
          />
        </Card>
      )}
    </div>
  );
}
