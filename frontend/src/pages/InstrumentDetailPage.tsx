import { useEffect, useMemo, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeftRight, Coins, Maximize2, TrendingUp, TriangleAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  TRADE_SORT_FIELDS,
  type InstrumentTransaction,
  type TradeSortField,
  type TradeStatusFilter,
} from '@/api/types';
import { ExpandableChartModal } from '@/components/charts/ExpandableChartModal';
import { BUY_MARKER_COLOR, PriceHistoryChart, SELL_MARKER_COLOR } from '@/components/charts/PriceHistoryChart';
import { BookingSheet, type Booking } from '@/components/domain/BookingSheet';
import { RowSheet } from '@/components/ui/DetailSheet';
import { useRowSheet } from '@/hooks/useRowSheet';
import { KpiCard } from '@/components/domain/KpiCard';
import { PriceChange } from '@/components/domain/PriceChange';
import { TimeframeBar } from '@/components/domain/TimeframeBar';
import { WatchlistButton } from '@/components/domain/WatchlistButton';
import { TradesTable } from '@/components/domain/TradesTable';
import { tradeSortOptions, tradeStatusFilter } from '@/components/domain/tradeSort';
import { Page, PageSection } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import type { DataTableColumn } from '@/components/ui/DataTable';
import { FilterGroup, ListHeader } from '@/components/ui/ListHeader';
import { PageTabs } from '@/components/ui/PageTabs';
import { PagedList } from '@/components/ui/PagedList';
import { EmptyState, ListSkeleton, QueryError, QueryState } from '@/components/ui/QueryState';
import { Skeleton } from '@/components/ui/Skeleton';
import { TransactionBadge } from '@/components/ui/TransactionBadge';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useInstrumentDetailQuery, useTradesQuery } from '@/hooks/useQueries';
import { byNumber, byText, useSortState, useSortedRows, type Comparator } from '@/hooks/useSort';
import { cn } from '@/lib/cn';
import { formatCurrency, formatDate, formatIrr, formatPercent, formatPrice, formatShares } from '@/lib/format';
import { SECURITY_TABS, type SecurityTab } from '@/lib/routes';
import { INBOUND_TYPES, OUTBOUND_TYPES } from '@/lib/transactionTypes';

const TX_FIELDS = ['date', 'type', 'portfolio', 'account', 'shares', 'fees', 'taxes', 'amount'] as const;
type TxSortField = (typeof TX_FIELDS)[number];
const DIV_FIELDS = ['date', 'account', 'shares', 'taxes', 'amount'] as const;
type DivSortField = (typeof DIV_FIELDS)[number];

const TX_COMPARATORS: Record<TxSortField, Comparator<InstrumentTransaction>> = {
  date: byText((tx) => tx.dateTime),
  type: byText((tx) => tx.type),
  portfolio: byText((tx) => tx.portfolioName),
  account: byText((tx) => tx.accountName),
  shares: byNumber((tx) => tx.shares),
  fees: byNumber((tx) => tx.fees),
  taxes: byNumber((tx) => tx.taxes),
  amount: byNumber((tx) => tx.amount),
};
const BY_DATE_DESC: Comparator<InstrumentTransaction> = (a, b) => b.dateTime.localeCompare(a.dateTime);

function toBooking(tx: InstrumentTransaction, securityName: string | undefined): Booking {
  return { ...tx, securityName: securityName ?? null };
}

function trendOf(value: number | null | undefined): 'positive' | 'negative' | 'neutral' {
  if (value === null || value === undefined) return 'neutral';
  return value > 0 ? 'positive' : value < 0 ? 'negative' : 'neutral';
}

export function InstrumentDetailPage() {
  const { uuid } = useParams<{ uuid: string }>();
  const { t } = useTranslation();
  const { currency, locale } = usePortfolio();
  const [fullscreenOpen, setFullscreenOpen] = useState(false);
  const [searchParams] = useSearchParams();
  const requestedTab = SECURITY_TABS.find((tab) => tab === searchParams.get('tab'));
  const [activeTab, setActiveTab] = useState<SecurityTab>(requestedTab ?? 'transactions');
  const sheet = useRowSheet<Booking>();
  const activityRef = useRef<HTMLDivElement>(null);
  const txSort = useSortState<TxSortField>({
    fields: TX_FIELDS,
    initial: 'date',
    ascending: ['type', 'portfolio', 'account'],
  });
  const divSort = useSortState<DivSortField>({ fields: DIV_FIELDS, initial: 'date', ascending: ['account'] });
  const [tradeStatus, setTradeStatus] = useState<TradeStatusFilter>('all');
  const tradeSort = useSortState<TradeSortField>({
    fields: TRADE_SORT_FIELDS,
    initial: 'entryDate',
    ascending: ['security'],
  });
  const detailQuery = useInstrumentDetailQuery(uuid);
  const tradesQuery = useTradesQuery({
    security: uuid,
    status: tradeStatus,
    sortBy: tradeSort.sortBy,
    sortDir: tradeSort.sortDir,
  });

  const data = detailQuery.data;
  const activeCurrency = data?.currency ?? currency;
  const sec = data?.security;
  const pos = data?.position;
  const isInitialLoading = !data && detailQuery.isPending;

  const { hasVisibleBuys, hasVisibleSells } = useMemo(() => {
    const prices = data?.prices ?? [];
    const txs = data?.transactions ?? [];
    if (prices.length === 0 || txs.length === 0) return { hasVisibleBuys: false, hasVisibleSells: false };
    const minDate = prices[0].date;
    const maxDate = prices[prices.length - 1].date;
    const visible = txs.filter((tx) => tx.date >= minDate && tx.date <= maxDate);
    return {
      hasVisibleBuys: visible.some((tx) => INBOUND_TYPES.has(tx.type)),
      hasVisibleSells: visible.some((tx) => OUTBOUND_TYPES.has(tx.type)),
    };
  }, [data]);

  const transactions = useSortedRows(data?.transactions, txSort, TX_COMPARATORS, BY_DATE_DESC);
  const dividendTxs = useMemo(() => (data?.transactions ?? []).filter((tx) => tx.type === 'DIVIDENDS'), [data]);
  const dividends = useSortedRows(dividendTxs, divSort, TX_COMPARATORS, BY_DATE_DESC);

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

  // Open at the top, or at the requested activity tab (aggregate rows deep-link here, e.g. dividends).
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [uuid]);
  useEffect(() => {
    if (requestedTab) setActiveTab(requestedTab);
  }, [uuid, requestedTab]);
  const hasData = Boolean(data);
  useEffect(() => {
    if (requestedTab && hasData) activityRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [uuid, requestedTab, hasData]);

  if (detailQuery.isError) {
    return (
      <Page>
        <PageHeader variant="detail" title="" />
        <QueryError query={detailQuery} />
      </Page>
    );
  }

  // One page for every security: position block only while held, activity only with history.
  const hasPosition = Boolean(pos && pos.shares !== 0);
  const hasHistory = (data?.transactions.length ?? 0) > 0 || (tradesQuery.data?.trades.length ?? 0) > 0;
  const shownGain = pos && pos.shares === 0 && pos.realizedGain !== 0 ? pos.realizedGain : pos?.unrealizedGain;
  const markerLegend =
    hasVisibleBuys || hasVisibleSells ? (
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
    ) : undefined;

  return (
    <Page>
      <PageHeader
        variant="detail"
        loading={!sec}
        title={sec?.name ?? ''}
        actions={
          sec && (
            <div className="text-right">
              <div className="text-xl md:text-2xl font-bold tabular-nums text-fg">
                {formatPrice(sec.latestPrice, sec.currency, locale)}
              </div>
              <PriceChange pct={sec.changePct} previousDate={sec.previousPriceDate} className="text-xs justify-end" />
              {sec.latestPrice === null && (
                <Badge variant="warning" className="mt-1">
                  {t('holdings.noQuote')}
                </Badge>
              )}
              {sec.latestPriceDate && (
                <div className="text-[11px] text-fg-muted">{formatDate(sec.latestPriceDate, locale)}</div>
              )}
            </div>
          )
        }
        subtitle={
          sec && (
            <div className="flex flex-wrap items-center gap-1.5 mt-1.5 text-xs text-fg-muted">
              {sec.ticker && <Badge>{sec.ticker}</Badge>}
              {pos && pos.shares < 0 && (
                <Badge variant="negative">
                  <TriangleAlert className="h-3 w-3" aria-hidden="true" />
                  {t('holdings.negativeShares')}
                </Badge>
              )}
              {sec.isin && <span>{sec.isin}</span>}
              {sec.wkn && <span className="hidden sm:inline">· {sec.wkn}</span>}
              <WatchlistButton securityUuid={sec.uuid} />
            </div>
          )
        }
      />

      {(isInitialLoading || hasPosition) && (
        <section
          aria-label={t('instrument.positionSummary')}
          className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-border border-b border-border md:bg-transparent md:border-none md:gap-4"
        >
          <KpiCard
            label={t('instrument.marketValue')}
            value={formatCurrency(pos?.marketValue, activeCurrency, locale)}
            subValue={pos ? t('instrument.shareCount', { count: pos.shares, shares: formatShares(pos.shares, locale) }) : undefined}
            loading={isInitialLoading}
          />
          <KpiCard
            label={
              pos && pos.shares === 0 && pos.realizedGain !== 0
                ? t('instrument.realizedGain')
                : t('instrument.unrealizedGain')
            }
            value={formatCurrency(shownGain, activeCurrency, locale, { signed: true })}
            subValue={formatPercent(pos && pos.shares === 0 ? pos.ttwror : pos?.unrealizedGainPct, locale, {
              signed: true,
              isRatio: true,
            })}
            trend={trendOf(shownGain)}
            loading={isInitialLoading}
          />
          <KpiCard
            label={t('instrument.costBasis')}
            value={formatCurrency(pos?.costBasis, activeCurrency, locale)}
            subValue={
              pos?.averagePurchasePrice !== null && pos?.averagePurchasePrice !== undefined
                ? `Ø ${formatPrice(pos.averagePurchasePrice, activeCurrency, locale)}`
                : undefined
            }
            loading={isInitialLoading}
          />
          <KpiCard
            label={t('instrument.dividendsReceived')}
            value={formatCurrency(pos?.dividendsTotal, activeCurrency, locale)}
            subValue={pos?.irr !== null && pos?.irr !== undefined ? `IRR ${formatIrr(pos.irr, locale)}` : undefined}
            loading={isInitialLoading}
          />
        </section>
      )}

      {/* Price history with buy/sell markers, fullscreen modal and inline timeframe pills */}
      <PageSection className="overflow-visible">
        <CardHeader>
          <CardTitle>{t('instrument.priceHistory')}</CardTitle>
          <div className="flex items-center gap-2.5">
            {markerLegend}
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setFullscreenOpen(true)}
              aria-label={t('overview.expandChart')}
              title={t('overview.expandChart')}
            >
              <Maximize2 className="h-4 w-4" />
            </Button>
            <ExpandableChartModal
              open={fullscreenOpen}
              onOpenChange={setFullscreenOpen}
              title={sec?.name ?? t('instrument.priceHistory')}
              rightControls={markerLegend}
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
                <EmptyState title={t('instrument.noPrices')} />
              )}
            </ExpandableChartModal>
          </div>
        </CardHeader>
        <CardContent
          className={`px-1 pb-2 md:px-4 md:pb-4 transition-opacity duration-150 ${
            detailQuery.isPlaceholderData ? 'opacity-80' : 'opacity-100'
          }`}
        >
          <QueryState
            query={detailQuery}
            loading={<Skeleton className="h-[250px] w-full mx-2.5 md:mx-0" />}
            isEmpty={(d) => d.prices.length === 0}
            emptyTitle={t('instrument.noPrices')}
          >
            {(d) => (
              <PriceHistoryChart
                prices={d.prices}
                transactions={d.transactions}
                currency={d.security.currency}
                securityName={d.security.name}
                className="h-[240px] sm:h-[290px]"
              />
            )}
          </QueryState>
          <div className="px-1.5 pt-2.5 mt-1 border-t border-border/60 flex justify-center md:justify-start">
            <TimeframeBar className="w-full md:w-auto" />
          </div>
        </CardContent>
      </PageSection>

      {/* Unified activity card: Transactions (N) | Trades (M) | Dividends (K) */}
      {(isInitialLoading || hasHistory) && (
        <div ref={activityRef}>
          <PageSection>
            <PageTabs
              value={activeTab}
              onValueChange={setActiveTab}
              ariaLabel={t('instrument.transactions')}
              swipe={false}
              className="md:px-4"
              tabs={[
                {
                  value: 'transactions',
                  label: t('transactions.title'),
                  icon: ArrowLeftRight,
                  count: isInitialLoading ? undefined : transactions.length,
                },
                { value: 'trades', label: t('trades.title'), icon: TrendingUp, count: tradesQuery.data?.trades.length },
                {
                  value: 'dividends',
                  label: t('dividends.dividendsLabel'),
                  icon: Coins,
                  count: isInitialLoading ? undefined : dividends.length,
                },
              ]}
            />
            {activeTab === 'trades' ? (
              <ListHeader
                summary={
                  tradesQuery.data && (
                    <>
                      {t('trades.count', { count: tradesQuery.data.trades.length })}
                      {tradesQuery.data.trades.length > 0 && (
                        <>
                          {' · '}
                          <span
                            title={t('trades.totalPnl')}
                            className={cn(
                              'font-semibold',
                              tradesQuery.data.summary.totalProfitLoss > 0
                                ? 'text-positive'
                                : tradesQuery.data.summary.totalProfitLoss < 0
                                  ? 'text-negative'
                                  : 'text-fg-muted',
                            )}
                          >
                            {formatCurrency(
                              tradesQuery.data.summary.totalProfitLoss,
                              tradesQuery.data.currency || activeCurrency,
                              locale,
                              { signed: true },
                            )}
                          </span>
                        </>
                      )}
                    </>
                  )
                }
                sort={{ state: tradeSort, options: tradeSortOptions(t, false) }}
                filter={{
                  activeCount: tradeStatus === 'all' ? 0 : 1,
                  onReset: () => setTradeStatus('all'),
                  children: (
                    <FilterGroup
                      label={t('trades.status')}
                      multiple
                      {...tradeStatusFilter(t, tradeStatus, setTradeStatus)}
                    />
                  ),
                }}
              />
            ) : activeTab === 'dividends' ? (
              <ListHeader
                summary={
                  pos &&
                  dividends.length > 0 && (
                    <span className="font-semibold text-positive" title={t('instrument.dividendsReceived')}>
                      {formatCurrency(pos.dividendsTotal, activeCurrency, locale)}
                    </span>
                  )
                }
                sort={{
                  state: divSort,
                  options: [
                    { value: 'date', label: t('transactions.date') },
                    { value: 'amount', label: t('transactions.amount') },
                    { value: 'taxes', label: t('transactions.taxes') },
                    { value: 'shares', label: t('transactions.shares') },
                    { value: 'account', label: t('transactions.cashAccount') },
                  ],
                }}
              />
            ) : (
              <ListHeader
                summary={t('transactions.count', { count: transactions.length })}
                sort={{
                  state: txSort,
                  options: [
                    { value: 'date', label: t('transactions.date') },
                    { value: 'amount', label: t('transactions.amount') },
                    { value: 'type', label: t('transactions.type') },
                    { value: 'shares', label: t('transactions.shares') },
                    { value: 'fees', label: t('transactions.fees') },
                    { value: 'taxes', label: t('transactions.taxes') },
                    { value: 'portfolio', label: t('transactions.portfolio') },
                    { value: 'account', label: t('transactions.cashAccount') },
                  ],
                }}
              />
            )}

            {activeTab === 'trades' ? (
              <QueryState
                query={tradesQuery}
                loading={<ListSkeleton rows={1} rowClassName="h-24" className="px-3.5 pb-3.5 md:px-5 md:pb-5" />}
              >
                {(trades) => (
                  <TradesTable
                    trades={trades.trades}
                    currency={trades.currency || activeCurrency}
                    showSecurity={false}
                    sort={tradeSort}
                    borderedTop={false}
                    emptyTitle={t('trades.empty')}
                  />
                )}
              </QueryState>
            ) : isInitialLoading ? (
              <ListSkeleton rows={1} rowClassName="h-32" className="px-3.5 pb-3.5 md:px-5 md:pb-5" />
            ) : activeTab === 'transactions' ? (
              <PagedList
                rows={transactions}
                rowType="event"
                onRowClick={(tx) => sheet.open(toBooking(tx, sec?.name))}
                getRowAriaLabel={(tx) =>
                  `${t(`transactions.types.${tx.type}`, { defaultValue: tx.type })} ${formatDate(tx.date, locale)}`
                }
                columns={txColumns}
                getRowKey={(tx) => tx.uuid}
                sort={txSort}
                compact
                emptyTitle={t('instrument.noTransactions')}
                renderMobileRow={(tx) => ({
                  main: (
                    <>
                      <div className="flex items-center gap-2">
                        <TransactionBadge type={tx.type} compact />
                        <span className="text-xs text-fg-muted tabular-nums">{formatDate(tx.date, locale)}</span>
                      </div>
                      <div className="text-xs text-fg-muted mt-1 truncate">
                        {[tx.portfolioName, tx.accountName].filter(Boolean).join(' · ')}
                      </div>
                    </>
                  ),
                  aside: (
                    <>
                      <div className="font-medium tabular-nums text-fg">
                        {formatCurrency(tx.amount, tx.currency, locale)}
                      </div>
                      {tx.shares !== null && tx.shares !== 0 && (
                        <div className="text-xs text-fg-muted tabular-nums">
                          {t('instrument.shareCount', { count: tx.shares, shares: formatShares(tx.shares, locale) })}
                        </div>
                      )}
                    </>
                  ),
                })}
              />
            ) : (
              <PagedList
                rows={dividends}
                rowType="event"
                onRowClick={(tx) => sheet.open(toBooking(tx, sec?.name))}
                getRowAriaLabel={(tx) =>
                  `${t(`transactions.types.${tx.type}`, { defaultValue: tx.type })} ${formatDate(tx.date, locale)}`
                }
                columns={divColumns}
                getRowKey={(tx) => tx.uuid}
                sort={divSort}
                compact
                emptyTitle={t('dividends.empty')}
                renderMobileRow={(tx) => ({
                  main: (
                    <>
                      <div className="text-sm font-medium text-fg tabular-nums">{formatDate(tx.date, locale)}</div>
                      <div className="text-xs text-fg-muted truncate mt-0.5 tabular-nums">
                        {[
                          tx.accountName || tx.portfolioName,
                          tx.shares !== null && tx.shares !== 0
                            ? t('instrument.shareCount', { count: tx.shares, shares: formatShares(tx.shares, locale) })
                            : null,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </div>
                    </>
                  ),
                  aside: (
                    <>
                      <div className="font-semibold tabular-nums text-positive">
                        {formatCurrency(tx.amount, tx.currency, locale)}
                      </div>
                      {tx.taxes > 0 && (
                        <div className="text-[11px] text-fg-muted tabular-nums">
                          {t('dividends.taxes')}: {formatCurrency(tx.taxes, tx.currency, locale)}
                        </div>
                      )}
                    </>
                  ),
                })}
              />
            )}
          </PageSection>
        </div>
      )}
      <RowSheet sheet={sheet}>
        {(booking, open, close) => (
          <BookingSheet booking={booking} open={open} onClose={close} showSecurityAction={false} />
        )}
      </RowSheet>
    </Page>
  );
}
