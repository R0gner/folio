import { useEffect, useMemo, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeftRight, Coins, Maximize2, Minimize2, Share2, SlidersHorizontal, TrendingUp, TriangleAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  TRADE_SORT_FIELDS,
  type InstrumentTransaction,
  type TradeSortField,
  type TradeStatusFilter,
} from '@/api/types';
import { FullscreenCard } from '@/components/charts/FullscreenCard';
import { PriceHistoryChart } from '@/components/charts/PriceHistoryChart';
import { buildPriceAxis } from '@/components/charts/priceAxis';
import { DEFAULT_PRICE_CHART_OPTIONS, isPriceChartOptions } from '@/components/charts/priceChartOptions';
import { createPriceScrubStore } from '@/components/charts/priceScrub';
import { BookingSheet, type Booking } from '@/components/domain/BookingSheet';
import { SecurityDayCurve, SecurityDayFigures } from '@/components/domain/DayPanel';
import { InstrumentMasterDataSection } from '@/components/domain/InstrumentMasterDataSection';
import { ShowMaxOfSecurity } from '@/components/domain/ShowMax';
import { RowSheet } from '@/components/ui/DetailSheet';
import { useRowSheet } from '@/hooks/useRowSheet';
import { KpiCard } from '@/components/domain/KpiCard';
import { PriceRangeFigures } from '@/components/domain/PriceRangeFigures';
import { PriceChartOptionsSheet } from '@/components/domain/PriceChartOptionsSheet';
import { RiskFigureList } from '@/components/domain/Risk';
import { PriceHeadline, ScrubTradeLines } from '@/components/domain/PriceScrubReadout';
import { TimeframeBar } from '@/components/domain/TimeframeBar';
import { WatchlistButton } from '@/components/domain/WatchlistButton';
import { TradesTable } from '@/components/domain/TradesTable';
import { tradeSortOptions, tradeStatusFilter } from '@/components/domain/tradeSort';
import { Page, PageSection } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { securityShareModel } from '@/components/share/securityShareModel';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { CardContent } from '@/components/ui/Card';
import type { DataTableColumn } from '@/components/ui/DataTable';
import { FilterGroup, ListHeader } from '@/components/ui/ListHeader';
import { PageTabs, TabPanel } from '@/components/ui/PageTabs';
import { PagedList } from '@/components/ui/PagedList';
import { ListSkeleton, QueryError, QueryState } from '@/components/ui/QueryState';
import { Skeleton } from '@/components/ui/Skeleton';
import { TransactionBadge } from '@/components/ui/TransactionBadge';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useCsvExportAction } from '@/hooks/useCsvExportAction';
import { useSecurityDay, useSecurityDayQuery } from '@/hooks/useDayView';
import { useLiveFocus, useQuoteTimes } from '@/hooks/useLive';
import { usePersistentState } from '@/hooks/usePersistentState';
import { usePageActions, useShareImage } from '@/hooks/usePageActions';
import { useEditActions } from '@/hooks/useEditActions';
import { useInstrumentAtMaxQuery, useInstrumentDetailQuery, useTradesQuery } from '@/hooks/useQueries';
import { byNumber, byText, useSortState, useSortedRows, type Comparator } from '@/hooks/useSort';
import { bookingPlace } from '@/lib/bookingPlace';
import { BELOW_TABLET, matchesMedia } from '@/lib/breakpoints';
import { cn } from '@/lib/cn';
import { formatCurrency, formatDate, formatIrr, formatPercent, formatPrice, formatShares } from '@/lib/format';
import { shareSubtitle } from '@/lib/shareImage/subtitle';
import { shareCountText } from '@/lib/shareCount';
import { netTotals } from '@/lib/netTotals';
import { SECURITY_RISK_METRICS, securityRiskFigure } from '@/lib/riskMetrics';
import { SECURITY_TABS, type SecurityTab } from '@/lib/routes';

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
  const { currency, locale, timeframe } = usePortfolio();
  const [fullscreenOpen, setFullscreenOpen] = useState(false);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [chartOptions, setChartOptions] = usePersistentState('folio.priceChart.options', DEFAULT_PRICE_CHART_OPTIONS, {
    storage: 'local',
    isValid: isPriceChartOptions,
  });
  const [scrubStore] = useState(createPriceScrubStore);
  const [modalScrubStore] = useState(createPriceScrubStore);
  const [searchParams] = useSearchParams();
  const requestedTab = SECURITY_TABS.find((tab) => tab === searchParams.get('tab'));
  const [activeTab, setActiveTab] = useState<SecurityTab>(requestedTab ?? 'transactions');
  const sheet = useRowSheet<Booking>();
  const editActions = useEditActions({ kind: 'security', uuid: uuid ?? '' });
  const exportPrices = useCsvExportAction(uuid ? { kind: 'prices', uuid } : null, {
    id: 'export-prices-csv',
    labelKey: 'export.csvQuotes',
  });
  const pageActions = useMemo(
    () => (exportPrices ? [...editActions, exportPrices] : editActions),
    [editActions, exportPrices],
  );
  usePageActions(pageActions);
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
  useLiveFocus(uuid);
  const quoteTimeOf = useQuoteTimes();
  const day = useSecurityDay(uuid);
  const dayData = useSecurityDayQuery(uuid, day.active && day.available).data;
  // The headline of the day view: the live quote against the close before, whatever period is selected.
  const dayQuote = day.active && !day.loading ? dayData?.quote : undefined;
  const tradesQuery = useTradesQuery({
    security: uuid,
    status: tradeStatus,
    sortBy: tradeSort.sortBy,
    sortDir: tradeSort.sortDir,
  });

  const data = detailQuery.data;
  const inPeriod = (data?.transactions.length ?? 0) > 0 || (tradesQuery.data?.trades.length ?? 0) > 0;
  const askWholeTime = timeframe !== 'MAX' && !inPeriod && Boolean(data) && !tradesQuery.isPending;
  const wholeTime = useInstrumentAtMaxQuery(uuid, askWholeTime).data;
  const activeCurrency = data?.currency ?? currency;
  const sec = data?.security;
  const pos = data?.position;
  const isInitialLoading = !data && detailQuery.isPending;

  const hasChart = useMemo(() => buildPriceAxis(data?.prices ?? [], data?.transactions ?? []).dates.length > 0, [data]);

  const shareModel = useMemo(() => {
    if (!data || day.active || data.prices.length < 2) return null;
    const period = { from: data.prices[0].date, to: data.prices[data.prices.length - 1].date };
    return securityShareModel(data, shareSubtitle({ ...period, filter: 'all' }, t, locale), t);
  }, [data, day.active, t, locale]);
  const openShareImage = useShareImage(shareModel);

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
        secondary: true,
        header: t('transactions.cashAccount'),
        sortKey: 'account',
        cellClassName: 'text-xs text-fg-muted max-w-[220px] truncate',
        cell: (tx) => tx.accountName || tx.portfolioName || '—',
      },
      {
        id: 'shares',
        secondary: true,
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
        secondary: true,
        header: t('transactions.portfolio'),
        sortKey: 'portfolio',
        cellClassName: 'text-xs text-fg-muted max-w-[300px] truncate',
        cell: (tx) => bookingPlace({ ...tx, accountName: null }) || '—',
      },
      {
        id: 'account',
        secondary: true,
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
        secondary: true,
        header: t('transactions.fees'),
        align: 'right',
        sortKey: 'fees',
        cellClassName: 'tabular-nums text-fg-muted whitespace-nowrap',
        cell: (tx) => (tx.fees > 0 ? formatCurrency(tx.fees, tx.currency, locale) : '—'),
      },
      {
        id: 'taxes',
        secondary: true,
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

  // On phones, if the user already scrolled into the activity list (so PageTabs are stuck under the
  // 48px top bar), switching tabs keeps PageTabs pinned at the top of the list instead of landing
  // halfway down another tab or bouncing back up to the chart.
  const selectActivityTab = (next: SecurityTab) => {
    setActiveTab(next);
    if (matchesMedia(BELOW_TABLET) && activityRef.current) {
      const anchorY = activityRef.current.getBoundingClientRect().top + window.scrollY - 48;
      if (window.scrollY > anchorY) {
        window.scrollTo({ top: Math.max(0, anchorY), behavior: 'instant' });
      }
    }
  };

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
  const hasHistory = inPeriod || (askWholeTime && (wholeTime?.transactions.length ?? 0) > 0);
  const shownGain = pos && pos.shares === 0 && pos.realizedGain !== 0 ? pos.realizedGain : pos?.unrealizedGain;

  // Header and chart are one card: a one-line title row (name | short id, star), then
  // the price row tied to the chart: price with change and date on the left; on the right the chart
  // buttons, which make room for the scrubbed day's markers while scrubbing.
  const shortId = sec?.ticker ?? sec?.wkn ?? null;
  // One card (title row, price row, chart, timeframe bar), shown on the page and, the same, full screen.
  const chartActions = (full: boolean) => (
    // Icons centred on the change/date line like the trade lines (the buttons are taller than the line).
    <div className="flex items-center -mr-2 -mb-2 tap:-mb-3">
      {/* Purchase price, scale and markers belong to the chart of the period. */}
      {!day.active && (
        <Button
          variant="ghost"
          size="icon"
          onClick={() => setOptionsOpen(true)}
          aria-label={t('instrument.chartOptions')}
          title={t('instrument.chartOptions')}
        >
          <SlidersHorizontal className="h-4 w-4" />
        </Button>
      )}
      {shareModel && openShareImage && (
        <Button variant="ghost" size="icon" onClick={openShareImage} aria-label={t('share.title')} title={t('share.title')}>
          <Share2 className="h-4 w-4" />
        </Button>
      )}
      <Button
        variant="ghost"
        size="icon"
        onClick={() => setFullscreenOpen(!full)}
        aria-label={t(full ? 'overview.closeFullscreen' : 'overview.expandChart')}
        title={t(full ? 'overview.closeFullscreen' : 'overview.expandChart')}
      >
        {full ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
      </Button>
    </div>
  );
  const fadeClass = `transition-opacity duration-150 ${detailQuery.isPlaceholderData ? 'opacity-80' : 'opacity-100'}`;
  const idActions = sec && (
    <div className="flex items-center gap-1 text-xs text-fg-muted" title={sec.isin ?? undefined}>
      {shortId && <Badge>{shortId}</Badge>}
      <WatchlistButton securityUuid={sec.uuid} />
    </div>
  );
  const cardBody = (full: boolean) => {
    const store = full ? modalScrubStore : scrubStore;
    return (
      <>
        <div className="flex min-h-16 items-end justify-between gap-3 px-4 pt-2 md:px-5">
          {sec && (
            <PriceHeadline
              store={store}
              prices={data?.prices ?? []}
              latestPrice={dayQuote?.price ?? sec.latestPrice}
              latestPriceDate={dayQuote?.date ?? sec.latestPriceDate}
              latestPriceTime={quoteTimeOf(sec.uuid, dayQuote?.date ?? sec.latestPriceDate)}
              previousClose={dayQuote ? (dayData?.previousClose ?? null) : undefined}
              currency={sec.currency}
              layout="hero"
              className="shrink-0"
            >
              {sec.latestPrice === null && (
                <Badge variant="warning" className="mt-1">
                  {t('holdings.noQuote')}
                </Badge>
              )}
            </PriceHeadline>
          )}
          <ScrubTradeLines
            store={store}
            idle={chartActions(full)}
            fixedHeight={false}
            currency={sec?.currency ?? null}
            // Bottom edge on the change/date line (its 20 px line box vs. the 16 px trade lines).
            className="min-w-0 pb-0.5"
          />
        </div>
        <CardContent className={cn('px-1 pb-2 pt-1 md:px-4 md:pb-3', full && 'flex-1 min-h-0 flex flex-col', fadeClass)}>
          {day.active ? (
            <SecurityDayCurve
              uuid={uuid}
              name={sec?.name ?? ''}
              view={day}
              store={store}
              className={full ? 'flex-1 min-h-0 w-full' : 'h-[240px] sm:h-[290px]'}
            />
          ) : (
            <QueryState
              query={detailQuery}
              loading={<Skeleton className="h-[250px] w-full mx-2.5 md:mx-0" />}
              isEmpty={() => !hasChart}
              emptyTitle={t('instrument.noPrices')}
              emptyAction={<ShowMaxOfSecurity uuid={uuid} has={(all) => all.prices.length > 0} />}
            >
              {(d) => (
                <PriceHistoryChart
                  prices={d.prices}
                  transactions={d.transactions}
                  events={d.events}
                  purchasePrice={d.position.averagePurchasePriceInSecurityCurrency}
                  options={chartOptions}
                  currency={d.security.currency}
                  securityName={d.security.name}
                  className={full ? 'flex-1 min-h-0 w-full' : 'h-[240px] sm:h-[290px]'}
                  scrubStore={store}
                />
              )}
            </QueryState>
          )}
          <div className="px-1.5 flex justify-center md:justify-start">
            <TimeframeBar className="w-full md:w-auto" day={day} />
          </div>
        </CardContent>
      </>
    );
  };

  return (
    <Page>
      <PageSection className="overflow-visible">
        <PageHeader
          variant="detail"
          loading={!sec}
          title={sec?.name ?? ''}
          adornment={sec?.retired && <Badge className="shrink-0">{t('instrument.inactive')}</Badge>}
          className="border-b-0 px-4 pt-3.5 pb-0 md:px-5 md:pt-3"
          actions={idActions}
          subtitle={
            pos &&
            pos.shares < 0 && (
              <Badge variant="negative" className="mt-1">
                <TriangleAlert className="h-3 w-3" aria-hidden="true" />
                {t('holdings.negativeShares')}
              </Badge>
            )
          }
        />
        {cardBody(false)}
        <FullscreenCard open={fullscreenOpen} onOpenChange={setFullscreenOpen} label={sec?.name ?? t('instrument.priceHistory')}>
          {/* Same title row as the page header (plain text here: the page keeps its one h1). */}
          <div className="flex items-start justify-between gap-3 px-4 pt-3.5 md:px-5 md:pt-3">
            <div className="flex items-center gap-2 min-w-0">
              <div className="text-xl md:text-2xl font-semibold tracking-tight text-fg line-clamp-2 break-words">{sec?.name}</div>
              {sec?.retired && <Badge className="shrink-0">{t('instrument.inactive')}</Badge>}
            </div>
            <div className="shrink-0">{idActions}</div>
          </div>
          {cardBody(true)}
        </FullscreenCard>
      </PageSection>

      {uuid && day.active && <SecurityDayFigures uuid={uuid} view={day} held={hasPosition} />}

      {(isInitialLoading || hasPosition) && (
        <section
          aria-label={t('instrument.positionSummary')}
          className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-border border-b border-border md:bg-transparent md:border-none md:gap-4"
        >
          <KpiCard
            label={t('instrument.marketValue')}
            value={formatCurrency(pos?.marketValue, activeCurrency, locale)}
            subValue={pos ? shareCountText(pos.shares, t, locale) : undefined}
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
            explains={['costFifo']}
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
            explains={pos?.irr !== null ? ['irr'] : undefined}
            ofSecurity
            value={formatCurrency(pos?.dividendsTotal, activeCurrency, locale)}
            subValue={pos?.irr !== null && pos?.irr !== undefined ? `${t('performance.colIrr')} ${formatIrr(pos.irr, locale)}` : undefined}
            loading={isInitialLoading}
          />
        </section>
      )}

      {data && !day.active && <PriceRangeFigures detail={data} />}

      {data?.risk && !day.active && (
        <PageSection title={t('performance.risk')} aside={t('instrument.riskHint')} detached>
          <div className={cn('@container', fadeClass)}>
            <RiskFigureList
              metrics={SECURITY_RISK_METRICS}
              figureOf={(metric) => securityRiskFigure(metric, { figures: data.risk!, locale, t })}
            />
          </div>
        </PageSection>
      )}

      {/* On phones the tabs and the master data together fill the screen, so changing to a short or empty tab
          keeps the tabs pinned under the 48px top bar. */}
      <div className={cn('md:space-y-5', (isInitialLoading || hasHistory) && 'max-md:min-h-[calc(100dvh-3rem-1.5rem)]')}>
        {/* Unified activity card: Transactions (N) | Trades (M) | Dividends (K) */}
        {(isInitialLoading || hasHistory) && (
          <div ref={activityRef} className="scroll-mt-12 md:scroll-mt-14">
            <PageSection>
              <div className="folio-sticky-tabs max-md:sticky max-md:top-12 max-md:z-20 bg-surface">
                <PageTabs
                  value={activeTab}
                  onValueChange={selectActivityTab}
                  ariaLabel={t('instrument.transactions')}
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
              </div>
              <TabPanel
                index={SECURITY_TABS.indexOf(activeTab)}
                className="md:space-y-0 max-md:[--folio-sticky-top:calc(3rem+45px)]"
              >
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
                    dividends.length > 0 && (
                      <>
                        {t('dividends.netAmount')}{' '}
                        <span className="font-semibold text-positive">
                          {netTotals(dividends).map((sum) => formatCurrency(sum.amount, sum.currency, locale)).join(' + ')}
                        </span>
                      </>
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
                  emptyTitle={t(timeframe === 'MAX' ? 'instrument.noTransactions' : 'instrument.noTransactionsInPeriod')}
                  emptyAction={<ShowMaxOfSecurity uuid={uuid} has={(all) => all.transactions.length > 0} />}
                  renderMobileRow={(tx) => ({
                    main: (
                      <>
                        <div className="flex items-center gap-2">
                          <TransactionBadge type={tx.type} compact />
                          <span className="text-xs text-fg-muted tabular-nums">{formatDate(tx.date, locale)}</span>
                        </div>
                        <div className="text-xs text-fg-muted mt-1 truncate">
                          {bookingPlace(tx)}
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
                            {shareCountText(tx.shares, t, locale)}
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
                  emptyAction={<ShowMaxOfSecurity uuid={uuid} has={(all) => all.transactions.some((tx) => tx.type === 'DIVIDENDS')} />}
                  renderMobileRow={(tx) => ({
                    main: (
                      <>
                        <div className="text-sm font-medium text-fg tabular-nums">{formatDate(tx.date, locale)}</div>
                        <div className="text-xs text-fg-muted truncate mt-0.5 tabular-nums">
                          {[
                            tx.accountName || tx.portfolioName,
                            tx.shares !== null && tx.shares !== 0
                              ? shareCountText(tx.shares, t, locale)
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
              </TabPanel>
            </PageSection>
          </div>
        )}
        {sec && <InstrumentMasterDataSection security={sec} />}
      </div>

      <PriceChartOptionsSheet
        open={optionsOpen}
        onOpenChange={setOptionsOpen}
        options={chartOptions}
        onChange={setChartOptions}
        hasPosition={hasPosition}
      />

      <RowSheet sheet={sheet}>
        {(booking, open, close) => (
          <BookingSheet booking={booking} open={open} onClose={close} showSecurityAction={false} />
        )}
      </RowSheet>
    </Page>
  );
}
