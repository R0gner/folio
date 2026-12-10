import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Maximize2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { InstrumentTransaction, TradeSortField, TradeStatusFilter } from '@/api/types';
import { ExpandableChartModal } from '@/components/charts/ExpandableChartModal';
import {
  BUY_MARKER_COLOR,
  PriceHistoryChart,
  SELL_MARKER_COLOR,
} from '@/components/charts/PriceHistoryChart';
import { KpiCard } from '@/components/domain/KpiCard';
import { EmptyState, ErrorBanner } from '@/components/domain/StateFeedback';
import { TimeframeBar } from '@/components/domain/TimeframeBar';
import { TradesTable } from '@/components/domain/TradesTable';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { DataTable, type DataTableColumn } from '@/components/ui/DataTable';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { Skeleton } from '@/components/ui/Skeleton';
import { TransactionBadge } from '@/components/ui/TransactionBadge';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useInstrumentDetailQuery, useTradesQuery } from '@/hooks/useQueries';
import { formatCurrency, formatDate, formatIrr, formatPercent, formatShares } from '@/lib/format';

type InstrumentTxSortField =
  | 'date'
  | 'type'
  | 'portfolio'
  | 'account'
  | 'shares'
  | 'fees'
  | 'taxes'
  | 'amount';

type ActivityTab = 'transactions' | 'trades' | 'dividends';
type InstrumentDivSortField = 'date' | 'account' | 'shares' | 'taxes' | 'amount';

export function InstrumentDetailPage() {
  const { uuid } = useParams<{ uuid: string }>();
  const navigate = useNavigate();
  const { t } = useTranslation();
  const { currency, locale, setDetailTitle } = usePortfolio();
  const [fullscreenOpen, setFullscreenOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<ActivityTab>('transactions');
  const [txSortBy, setTxSortBy] = useState<InstrumentTxSortField>('date');
  const [txSortDir, setTxSortDir] = useState<'asc' | 'desc'>('desc');
  const [divSortBy, setDivSortBy] = useState<InstrumentDivSortField>('date');
  const [divSortDir, setDivSortDir] = useState<'asc' | 'desc'>('desc');
  const [tradeStatus, setTradeStatus] = useState<TradeStatusFilter>('all');
  const [tradeSortBy, setTradeSortBy] = useState<TradeSortField>('entryDate');
  const [tradeSortDir, setTradeSortDir] = useState<'asc' | 'desc'>('desc');
  const detailQuery = useInstrumentDetailQuery(uuid);
  const tradesQuery = useTradesQuery({
    security: uuid,
    status: tradeStatus,
    sortBy: tradeSortBy,
    sortDir: tradeSortDir,
  });

  const data = detailQuery.data;
  const activeCurrency = data?.currency ?? currency;
  const sec = data?.security;
  const pos = data?.position;
  const isInitialLoading = !data && detailQuery.isPending;

  const { hasVisibleBuys, hasVisibleSells } = useMemo(() => {
    const prices = data?.prices ?? [];
    const txs = data?.transactions ?? [];
    if (prices.length === 0 || txs.length === 0) {
      return { hasVisibleBuys: false, hasVisibleSells: false };
    }
    const minDate = prices[0].date;
    const maxDate = prices[prices.length - 1].date;
    let buys = false;
    let sells = false;
    for (const tx of txs) {
      if (tx.date < minDate || tx.date > maxDate) continue;
      if (tx.type === 'BUY' || tx.type === 'DELIVERY_INBOUND') buys = true;
      if (tx.type === 'SELL' || tx.type === 'DELIVERY_OUTBOUND') sells = true;
    }
    return { hasVisibleBuys: buys, hasVisibleSells: sells };
  }, [data]);

  const sortedTransactions = useMemo(() => {
    const list = (data?.transactions ?? []).slice();
    const dir = txSortDir === 'asc' ? 1 : -1;
    list.sort((a, b) => {
      let cmp = 0;
      switch (txSortBy) {
        case 'type':
          cmp = a.type.localeCompare(b.type);
          break;
        case 'portfolio':
          cmp = (a.portfolioName ?? '').localeCompare(b.portfolioName ?? '');
          break;
        case 'account':
          cmp = (a.accountName ?? '').localeCompare(b.accountName ?? '');
          break;
        case 'shares':
          cmp = (a.shares ?? 0) - (b.shares ?? 0);
          break;
        case 'fees':
          cmp = a.fees - b.fees;
          break;
        case 'taxes':
          cmp = a.taxes - b.taxes;
          break;
        case 'amount':
          cmp = a.amount - b.amount;
          break;
        case 'date':
        default:
          cmp = a.dateTime.localeCompare(b.dateTime);
          break;
      }
      if (cmp !== 0) return cmp * dir;
      return b.dateTime.localeCompare(a.dateTime);
    });
    return list;
  }, [data?.transactions, txSortBy, txSortDir]);

  const handleTxSort = (key: string) => {
    const field = key as InstrumentTxSortField;
    if (txSortBy === field) {
      setTxSortDir((prev) => (prev === 'desc' ? 'asc' : 'desc'));
    } else {
      setTxSortBy(field);
      setTxSortDir(field === 'type' || field === 'portfolio' || field === 'account' ? 'asc' : 'desc');
    }
  };

  const sortedDividends = useMemo(() => {
    const list = (data?.transactions ?? []).filter((tx) => tx.type === 'DIVIDENDS');
    const dir = divSortDir === 'asc' ? 1 : -1;
    list.sort((a, b) => {
      let cmp = 0;
      switch (divSortBy) {
        case 'account':
          cmp = (a.accountName ?? '').localeCompare(b.accountName ?? '');
          break;
        case 'shares':
          cmp = (a.shares ?? 0) - (b.shares ?? 0);
          break;
        case 'taxes':
          cmp = a.taxes - b.taxes;
          break;
        case 'amount':
          cmp = a.amount - b.amount;
          break;
        case 'date':
        default:
          cmp = a.dateTime.localeCompare(b.dateTime);
          break;
      }
      if (cmp !== 0) return cmp * dir;
      return b.dateTime.localeCompare(a.dateTime);
    });
    return list;
  }, [data?.transactions, divSortBy, divSortDir]);

  const handleDivSort = (key: string) => {
    const field = key as InstrumentDivSortField;
    if (divSortBy === field) {
      setDivSortDir((prev) => (prev === 'desc' ? 'asc' : 'desc'));
    } else {
      setDivSortBy(field);
      setDivSortDir(field === 'account' ? 'asc' : 'desc');
    }
  };

  const divColumns = useMemo<DataTableColumn<InstrumentTransaction>[]>(
    () => [
      {
        id: 'date',
        header: t('transactions.date'),
        sortKey: 'date',
        cellClassName: 'tabular-nums text-fg-muted whitespace-nowrap',
        cell: (tx) => formatDate(tx.date, locale),
      },
      {
        id: 'account',
        header: t('transactions.cashAccount'),
        sortKey: 'account',
        cellClassName: 'text-xs text-fg-muted max-w-[220px] truncate',
        cell: (tx) => tx.accountName || tx.portfolioName || '—',
      },
      {
        id: 'shares',
        header: t('transactions.shares'),
        align: 'right',
        sortKey: 'shares',
        cellClassName: 'tabular-nums text-fg-muted whitespace-nowrap',
        cell: (tx) => (tx.shares !== null && tx.shares !== 0 ? formatShares(tx.shares, locale) : '—'),
      },
      {
        id: 'taxes',
        header: t('transactions.taxes'),
        align: 'right',
        sortKey: 'taxes',
        cellClassName: 'tabular-nums text-fg-muted whitespace-nowrap',
        cell: (tx) => (tx.taxes > 0 ? formatCurrency(tx.taxes, tx.currency, locale) : '—'),
      },
      {
        id: 'amount',
        header: t('transactions.amount'),
        align: 'right',
        sortKey: 'amount',
        cellClassName: 'font-semibold tabular-nums text-positive whitespace-nowrap',
        cell: (tx) => formatCurrency(tx.amount, tx.currency, locale),
      },
    ],
    [t, locale],
  );

  const txColumns = useMemo<DataTableColumn<InstrumentTransaction>[]>(
    () => [
      {
        id: 'date',
        header: t('transactions.date'),
        sortKey: 'date',
        cellClassName: 'tabular-nums text-fg-muted whitespace-nowrap',
        cell: (tx) => formatDate(tx.date, locale),
      },
      {
        id: 'type',
        header: t('transactions.type'),
        sortKey: 'type',
        cellClassName: 'whitespace-nowrap',
        cell: (tx) => <TransactionBadge type={tx.type} />,
      },
      {
        id: 'portfolio',
        header: t('transactions.portfolio'),
        sortKey: 'portfolio',
        cellClassName: 'text-xs text-fg-muted max-w-[180px] truncate',
        cell: (tx) => tx.portfolioName || '—',
      },
      {
        id: 'account',
        header: t('transactions.cashAccount'),
        sortKey: 'account',
        cellClassName: 'text-xs text-fg-muted max-w-[180px] truncate',
        cell: (tx) => tx.accountName || '—',
      },
      {
        id: 'shares',
        header: t('transactions.shares'),
        align: 'right',
        sortKey: 'shares',
        cellClassName: 'tabular-nums text-fg-muted whitespace-nowrap',
        cell: (tx) => (tx.shares !== null && tx.shares !== 0 ? formatShares(tx.shares, locale) : '—'),
      },
      {
        id: 'fees',
        header: t('transactions.fees'),
        align: 'right',
        sortKey: 'fees',
        cellClassName: 'tabular-nums text-fg-muted whitespace-nowrap',
        cell: (tx) => (tx.fees > 0 ? formatCurrency(tx.fees, tx.currency, locale) : '—'),
      },
      {
        id: 'taxes',
        header: t('transactions.taxes'),
        align: 'right',
        sortKey: 'taxes',
        cellClassName: 'tabular-nums text-fg-muted whitespace-nowrap',
        cell: (tx) => (tx.taxes > 0 ? formatCurrency(tx.taxes, tx.currency, locale) : '—'),
      },
      {
        id: 'amount',
        header: t('transactions.amount'),
        align: 'right',
        sortKey: 'amount',
        cellClassName: 'font-medium tabular-nums text-fg whitespace-nowrap',
        cell: (tx) => formatCurrency(tx.amount, tx.currency, locale),
      },
    ],
    [t, locale],
  );

  // Scroll to top when opening a security detail page
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [uuid]);

  // Populate sticky mobile top bar with Security Name
  useEffect(() => {
    if (sec?.name) {
      setDetailTitle(sec.name);
    }
    return () => setDetailTitle(null);
  }, [sec?.name, setDetailTitle]);

  const handleBack = () => {
    const historyState = window.history.state as { idx?: number } | null;
    if (historyState && typeof historyState.idx === 'number' && historyState.idx > 0) {
      navigate(-1);
    } else {
      navigate('/holdings');
    }
  };

  if (detailQuery.isError) {
    return (
      <div className="space-y-4 p-3.5 md:p-0">
        <Button variant="ghost" size="sm" onClick={handleBack}>
          <ArrowLeft className="h-4 w-4" />
          {t('controls.back')}
        </Button>
        <ErrorBanner
          message={detailQuery.error instanceof Error ? detailQuery.error.message : undefined}
          onRetry={() => void detailQuery.refetch()}
        />
      </div>
    );
  }

  return (
    <div className="space-y-0 md:space-y-5">
      {/* Header: Desktop shows Back button + Name; Mobile starts directly with Ticker/ISIN + Price (name is in sticky top bar!) */}
      <div className="px-3.5 py-3 md:p-0 border-b border-border md:border-none bg-surface md:bg-transparent">
        <div className="hidden md:flex items-center gap-2 mb-2">
          <Button variant="ghost" size="sm" onClick={handleBack} className="-ml-2 h-8">
            <ArrowLeft className="h-4 w-4" />
            {t('controls.back')}
          </Button>
        </div>

        {isInitialLoading ? (
          <Skeleton className="h-10 w-64" />
        ) : sec ? (
          <div className="flex items-end justify-between gap-3">
            <div className="min-w-0">
              <h2 className="hidden md:block text-xl font-semibold tracking-tight text-fg truncate">
                {sec.name}
              </h2>
              <div className="flex flex-wrap items-center gap-1.5 md:mt-1 text-xs text-fg-muted">
                {sec.ticker && <Badge>{sec.ticker}</Badge>}
                {sec.isin && <span>{sec.isin}</span>}
                {sec.wkn && <span className="hidden sm:inline">· {sec.wkn}</span>}
              </div>
            </div>
            <div className="text-right shrink-0">
              <div className="text-xl md:text-2xl font-bold tabular-nums text-fg">
                {formatCurrency(sec.latestPrice, sec.currency, locale)}
              </div>
              {sec.latestPriceDate && (
                <div className="text-[11px] text-fg-muted">
                  {formatDate(sec.latestPriceDate, locale)}
                </div>
              )}
            </div>
          </div>
        ) : null}
      </div>

      {/* Position Stats */}
      <section
        aria-label={t('instrument.positionSummary')}
        className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-border border-b border-border md:bg-transparent md:border-none md:gap-4"
      >
        <KpiCard
          label={t('instrument.marketValue')}
          value={formatCurrency(pos?.marketValue, activeCurrency, locale)}
          subValue={pos ? `${formatShares(pos.shares, locale)} ${t('instrument.shares')}` : undefined}
          loading={isInitialLoading}
        />
        <KpiCard
          label={
            pos && pos.shares === 0 && pos.realizedGain !== 0
              ? t('instrument.realizedGain')
              : t('instrument.unrealizedGain')
          }
          value={formatCurrency(
            pos && pos.shares === 0 && pos.realizedGain !== 0
              ? pos.realizedGain
              : pos?.unrealizedGain,
            activeCurrency,
            locale,
            { signed: true },
          )}
          subValue={formatPercent(
            pos && pos.shares === 0 ? pos.ttwror : pos?.unrealizedGainPct,
            locale,
            { signed: true, isRatio: true },
          )}
          trend={
            pos
              ? (pos.shares === 0 && pos.realizedGain !== 0 ? pos.realizedGain : pos.unrealizedGain) > 0
                ? 'positive'
                : (pos.shares === 0 && pos.realizedGain !== 0 ? pos.realizedGain : pos.unrealizedGain) < 0
                  ? 'negative'
                  : 'neutral'
              : 'neutral'
          }
          loading={isInitialLoading}
        />
        <KpiCard
          label={t('instrument.costBasis')}
          value={formatCurrency(pos?.costBasis, activeCurrency, locale)}
          subValue={
            pos?.averagePurchasePrice !== null && pos?.averagePurchasePrice !== undefined
              ? `Ø ${formatCurrency(pos.averagePurchasePrice, activeCurrency, locale)}`
              : undefined
          }
          loading={isInitialLoading}
        />
        <KpiCard
          label={t('instrument.dividendsReceived')}
          value={formatCurrency(pos?.dividendsTotal, activeCurrency, locale)}
          subValue={
            pos?.irr !== null && pos?.irr !== undefined
              ? `IRR ${formatIrr(pos.irr, locale)}`
              : undefined
          }
          loading={isInitialLoading}
        />
      </section>

      {/* Price History Chart with Buy/Sell Markers, Fullscreen Modal & Inline Timeframe Pills */}
      <Card bleed className="border-t-0 md:border-t">
        <CardHeader>
          <CardTitle>{t('instrument.priceHistory')}</CardTitle>
          <div className="flex items-center gap-2.5">
            {(hasVisibleBuys || hasVisibleSells) && (
              <div className="flex items-center gap-3 text-xs text-fg-muted">
                {hasVisibleBuys && (
                  <span className="inline-flex items-center gap-1">
                    <span style={{ color: BUY_MARKER_COLOR }} aria-hidden="true">
                      ▲
                    </span>
                    {t('instrument.buyMarker')}
                  </span>
                )}
                {hasVisibleSells && (
                  <span className="inline-flex items-center gap-1">
                    <span style={{ color: SELL_MARKER_COLOR }} aria-hidden="true">
                      ▼
                    </span>
                    {t('instrument.sellMarker')}
                  </span>
                )}
              </div>
            )}

            <Button
              variant="ghost"
              size="icon"
              onClick={() => setFullscreenOpen(true)}
              aria-label={t('overview.expandChart')}
              title={t('overview.expandChart')}
              className="h-9 w-9"
            >
              <Maximize2 className="h-4 w-4" />
            </Button>

            <ExpandableChartModal
              open={fullscreenOpen}
              onOpenChange={setFullscreenOpen}
              title={sec?.name ?? t('instrument.priceHistory')}
              rightControls={
                hasVisibleBuys || hasVisibleSells ? (
                  <div className="flex items-center gap-2 text-xs text-fg-muted">
                    {hasVisibleBuys && (
                      <span className="inline-flex items-center gap-1">
                        <span style={{ color: BUY_MARKER_COLOR }} aria-hidden="true">▲</span>
                        {t('instrument.buyMarker')}
                      </span>
                    )}
                    {hasVisibleSells && (
                      <span className="inline-flex items-center gap-1">
                        <span style={{ color: SELL_MARKER_COLOR }} aria-hidden="true">▼</span>
                        {t('instrument.sellMarker')}
                      </span>
                    )}
                  </div>
                ) : undefined
              }
            >
              {data && data.prices.length > 0 ? (
                <PriceHistoryChart
                  prices={data.prices}
                  transactions={data.transactions}
                  currency={data.security.currency}
                  securityName={data.security.name}
                  className="h-full w-full min-h-0"
                />
              ) : (
                <EmptyState title={t('overview.noData')} />
              )}
            </ExpandableChartModal>
          </div>
        </CardHeader>
        <CardContent
          className={`px-1 pb-2 md:px-4 md:pb-4 transition-opacity duration-150 ${
            detailQuery.isPlaceholderData ? 'opacity-80' : 'opacity-100'
          }`}
        >
          {isInitialLoading ? (
            <div className="px-2.5 md:px-0">
              <Skeleton className="h-[250px] w-full" />
            </div>
          ) : data && data.prices.length > 0 ? (
            <PriceHistoryChart
              prices={data.prices}
              transactions={data.transactions}
              currency={data.security.currency}
              securityName={data.security.name}
              className="h-[240px] sm:h-[290px]"
            />
          ) : (
            <EmptyState title={t('overview.noData')} />
          )}

          <div className="px-1.5 pt-2.5 mt-1 border-t border-border/60 flex justify-center md:justify-start">
            <TimeframeBar className="w-full md:w-auto" />
          </div>
        </CardContent>
      </Card>

      {/* Unified Activity Card: Transactions (N) | Trades (M) | Dividends (K) */}
      <Card bleed className="border-t-0 md:border-t overflow-hidden">
        <CardHeader className="px-3.5 py-2.5 md:px-4 md:py-2.5">
          <SegmentedControl
            value={activeTab}
            onValueChange={setActiveTab}
            ariaLabel={t('instrument.transactions')}
            size="sm"
            options={[
              {
                value: 'transactions',
                label: isInitialLoading
                  ? t('transactions.title')
                  : `${t('transactions.title')} (${sortedTransactions.length})`,
              },
              {
                value: 'trades',
                label: tradesQuery.data
                  ? `${t('trades.title')} (${tradesQuery.data.trades.length})`
                  : t('trades.title'),
              },
              {
                value: 'dividends',
                label: isInitialLoading
                  ? t('dividends.dividendsLabel')
                  : `${t('dividends.dividendsLabel')} (${sortedDividends.length})`,
              },
            ]}
          />
          {activeTab === 'trades' && (
            <div className="flex flex-wrap items-center gap-2.5">
              {tradesQuery.data && tradesQuery.data.trades.length > 0 && (
                <span
                  title={t('trades.totalPnl')}
                  className={`text-xs font-semibold tabular-nums ${
                    tradesQuery.data.summary.totalProfitLoss > 0
                      ? 'text-positive'
                      : tradesQuery.data.summary.totalProfitLoss < 0
                        ? 'text-negative'
                        : 'text-fg-muted'
                  }`}
                >
                  {formatCurrency(
                    tradesQuery.data.summary.totalProfitLoss,
                    tradesQuery.data.currency || activeCurrency,
                    locale,
                    { signed: true },
                  )}
                </span>
              )}
              <SegmentedControl
                value={tradeStatus}
                onValueChange={setTradeStatus}
                ariaLabel={t('trades.status')}
                size="sm"
                options={[
                  { value: 'all', label: t('trades.statusAll') },
                  { value: 'open', label: t('trades.statusOpen') },
                  { value: 'closed', label: t('trades.statusClosed') },
                ]}
              />
            </div>
          )}
          {activeTab === 'dividends' && pos && sortedDividends.length > 0 && (
            <span
              title={t('instrument.dividendsReceived')}
              className="text-xs font-semibold tabular-nums text-positive"
            >
              {formatCurrency(pos.dividendsTotal, activeCurrency, locale)}
            </span>
          )}
        </CardHeader>
        <CardContent className="px-0 pb-1 md:px-0 md:pb-0">
          {activeTab === 'transactions' ? (
            isInitialLoading ? (
              <div className="px-3.5 md:px-5 md:pb-5">
                <Skeleton className="h-32 w-full" />
              </div>
            ) : sortedTransactions.length === 0 ? (
              <EmptyState title={t('instrument.noTransactions')} />
            ) : (
              <>
                {/* Canonical Desktop Single-Line Sortable DataTable (>= 768px) */}
                <div className="hidden md:block">
                  <DataTable
                    data={sortedTransactions}
                    columns={txColumns}
                    getRowKey={(tx) => tx.uuid}
                    sortBy={txSortBy}
                    sortDir={txSortDir}
                    onSort={handleTxSort}
                    compact
                    borderedTop
                  />
                </div>

                {/* Mobile Compact 2-Line List (< 768px) */}
                <div className="md:hidden divide-y divide-border border-t border-border">
                  {sortedTransactions.map((tx) => (
                    <div
                      key={tx.uuid}
                      className="flex items-center justify-between gap-3 py-2.5 px-3.5 text-sm"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <TransactionBadge type={tx.type} compact />
                          <span className="text-xs text-fg-muted tabular-nums">
                            {formatDate(tx.date, locale)}
                          </span>
                        </div>
                        <div className="text-xs text-fg-muted mt-1 truncate">
                          {[tx.portfolioName, tx.accountName].filter(Boolean).join(' · ')}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="font-medium tabular-nums text-fg">
                          {formatCurrency(tx.amount, tx.currency, locale)}
                        </div>
                        {tx.shares !== null && tx.shares !== 0 && (
                          <div className="text-xs text-fg-muted tabular-nums">
                            {formatShares(tx.shares, locale)} {t('instrument.shares')}
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )
          ) : activeTab === 'trades' ? (
            !tradesQuery.data && tradesQuery.isPending ? (
              <div className="px-3.5 md:px-5 md:pb-5">
                <Skeleton className="h-24 w-full" />
              </div>
            ) : tradesQuery.data && tradesQuery.data.trades.length > 0 ? (
              <TradesTable
                trades={tradesQuery.data.trades}
                currency={tradesQuery.data.currency || activeCurrency}
                showSecurity={false}
                sortBy={tradeSortBy}
                sortDir={tradeSortDir}
                onSortChange={(field, dir) => {
                  setTradeSortBy(field);
                  setTradeSortDir(dir);
                }}
              />
            ) : (
              <EmptyState title={t('trades.empty')} />
            )
          ) : isInitialLoading ? (
            <div className="px-3.5 md:px-5 md:pb-5">
              <Skeleton className="h-24 w-full" />
            </div>
          ) : sortedDividends.length === 0 ? (
            <EmptyState title={t('dividends.empty')} />
          ) : (
            <>
              {/* Desktop Sortable Dividends DataTable */}
              <div className="hidden md:block">
                <DataTable
                  data={sortedDividends}
                  columns={divColumns}
                  getRowKey={(tx) => tx.uuid}
                  sortBy={divSortBy}
                  sortDir={divSortDir}
                  onSort={handleDivSort}
                  compact
                  borderedTop
                />
              </div>

              {/* Mobile Compact Dividends List */}
              <div className="md:hidden divide-y divide-border border-t border-border">
                {sortedDividends.map((tx) => (
                  <div
                    key={tx.uuid}
                    className="flex items-center justify-between gap-3 py-2.5 px-3.5 text-sm"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-fg tabular-nums">
                        {formatDate(tx.date, locale)}
                      </div>
                      <div className="text-xs text-fg-muted truncate mt-0.5 tabular-nums">
                        {[
                          tx.accountName || tx.portfolioName,
                          tx.shares !== null && tx.shares !== 0
                            ? `${formatShares(tx.shares, locale)} ${t('instrument.shares')}`
                            : null,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="font-semibold tabular-nums text-positive">
                        {formatCurrency(tx.amount, tx.currency, locale)}
                      </div>
                      {tx.taxes > 0 && (
                        <div className="text-[11px] text-fg-muted tabular-nums">
                          {t('dividends.taxes')}: {formatCurrency(tx.taxes, tx.currency, locale)}
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
