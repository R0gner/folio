import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import * as Dialog from '@radix-ui/react-dialog';
import { ArrowDown, ArrowLeft, ArrowUp, ArrowUpDown, Maximize2, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { dismissAllChartTooltips } from '@/components/charts/EChart';
import {
  BUY_MARKER_COLOR,
  PriceHistoryChart,
  SELL_MARKER_COLOR,
} from '@/components/charts/PriceHistoryChart';
import { KpiCard } from '@/components/domain/KpiCard';
import { EmptyState, ErrorBanner } from '@/components/domain/StateFeedback';
import { TIMEFRAMES, TimeframeBar } from '@/components/domain/TimeframeBar';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { Skeleton } from '@/components/ui/Skeleton';
import { TransactionBadge } from '@/components/ui/TransactionBadge';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useInstrumentDetailQuery } from '@/hooks/useQueries';
import { formatCurrency, formatDate, formatPercent, formatShares } from '@/lib/format';

type InstrumentTxSortField =
  | 'date'
  | 'type'
  | 'portfolio'
  | 'account'
  | 'shares'
  | 'fees'
  | 'taxes'
  | 'amount';

export function InstrumentDetailPage() {
  const { uuid } = useParams<{ uuid: string }>();
  const navigate = useNavigate();
  const { t } = useTranslation();
  const { currency, locale, timeframe, setTimeframe, setDetailTitle } = usePortfolio();
  const [fullscreenOpen, setFullscreenOpen] = useState(false);
  const [txSortBy, setTxSortBy] = useState<InstrumentTxSortField>('date');
  const [txSortDir, setTxSortDir] = useState<'asc' | 'desc'>('desc');
  const detailQuery = useInstrumentDetailQuery(uuid);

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

  const handleTxSort = (field: InstrumentTxSortField) => {
    if (txSortBy === field) {
      setTxSortDir((prev) => (prev === 'desc' ? 'asc' : 'desc'));
    } else {
      setTxSortBy(field);
      setTxSortDir(field === 'type' || field === 'portfolio' || field === 'account' ? 'asc' : 'desc');
    }
  };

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
              ? `IRR ${formatPercent(pos.irr, locale, { signed: true, isRatio: true })}`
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

            <Dialog.Root
              open={fullscreenOpen}
              onOpenChange={(open) => {
                dismissAllChartTooltips();
                setFullscreenOpen(open);
              }}
            >
              <Dialog.Trigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={t('overview.expandChart')}
                  title={t('overview.expandChart')}
                  className="h-9 w-9"
                >
                  <Maximize2 className="h-4 w-4" />
                </Button>
              </Dialog.Trigger>
              <Dialog.Portal>
                <Dialog.Overlay className="fixed inset-0 z-50 bg-black/70" />
                <Dialog.Content
                  aria-describedby={undefined}
                  className="fixed inset-0 h-[100dvh] w-screen z-50 flex flex-col bg-bg pb-[env(safe-area-inset-bottom)] focus:outline-none overflow-hidden"
                >
                  <Dialog.Title className="sr-only">
                    {sec?.name ? `${sec.name} — ${t('instrument.priceHistory')}` : t('instrument.priceHistory')}
                  </Dialog.Title>

                  {/* Portrait (<640px & portrait): 2 Clean Rows */}
                  <div className="flex flex-col sm:hidden landscape:hidden border-b border-border bg-surface shrink-0">
                    <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-border/60">
                      <span className="text-sm font-semibold text-fg truncate">
                        {sec?.name ?? t('instrument.priceHistory')}
                      </span>
                      <div className="flex items-center gap-2 shrink-0">
                        {(hasVisibleBuys || hasVisibleSells) && (
                          <div className="flex items-center gap-2 text-[11px] text-fg-muted">
                            {hasVisibleBuys && (
                              <span className="inline-flex items-center gap-0.5">
                                <span style={{ color: BUY_MARKER_COLOR }} aria-hidden="true">▲</span>
                                {t('instrument.buyMarker')}
                              </span>
                            )}
                            {hasVisibleSells && (
                              <span className="inline-flex items-center gap-0.5">
                                <span style={{ color: SELL_MARKER_COLOR }} aria-hidden="true">▼</span>
                                {t('instrument.sellMarker')}
                              </span>
                            )}
                          </div>
                        )}
                        <Dialog.Close asChild>
                          <Button
                            variant="ghost"
                            size="iconSm"
                            aria-label={t('overview.closeFullscreen')}
                            className="h-9 w-9"
                          >
                            <X className="h-4 w-4" />
                          </Button>
                        </Dialog.Close>
                      </div>
                    </div>
                    <div className="grid grid-cols-7 gap-1 px-2 py-1.5" role="group" aria-label="Timeframe">
                      {TIMEFRAMES.map((tf) => (
                        <Button
                          key={tf}
                          variant={timeframe === tf ? 'pillActive' : 'pill'}
                          size="sm"
                          onClick={() => setTimeframe(tf)}
                          aria-pressed={timeframe === tf}
                          className="h-8 px-1 justify-center"
                        >
                          {t(`timeframes.${tf}`)}
                        </Button>
                      ))}
                    </div>
                  </div>

                  {/* Landscape & Desktop: Ultra-Compact Single Row */}
                  <div className="hidden sm:flex landscape:flex h-11 px-2 border-b border-border items-center justify-between gap-2 shrink-0 bg-surface">
                    <div role="group" aria-label="Timeframe" className="flex items-center gap-0.5 min-w-0">
                      {TIMEFRAMES.map((tf) => (
                        <Button
                          key={tf}
                          variant={timeframe === tf ? 'pillActive' : 'pill'}
                          size="sm"
                          onClick={() => setTimeframe(tf)}
                          aria-pressed={timeframe === tf}
                          className="h-7 px-2 shrink-0"
                        >
                          {t(`timeframes.${tf}`)}
                        </Button>
                      ))}
                    </div>

                    <div className="flex items-center gap-2.5 shrink-0">
                      {(hasVisibleBuys || hasVisibleSells) && (
                        <div className="flex items-center gap-2.5 text-xs text-fg-muted">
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
                      )}
                      <Dialog.Close asChild>
                        <Button
                          variant="ghost"
                          size="iconSm"
                          aria-label={t('overview.closeFullscreen')}
                          className="h-9 w-9"
                        >
                          <X className="h-4 w-4" />
                        </Button>
                      </Dialog.Close>
                    </div>
                  </div>

                  <div className="flex-1 min-h-0 w-full px-1 pt-1">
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
                  </div>
                </Dialog.Content>
              </Dialog.Portal>
            </Dialog.Root>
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

      {/* Instrument Transactions: Desktop single-line sortable table + Mobile 2-line list */}
      <Card bleed className="border-t-0 md:border-t overflow-hidden">
        <CardHeader>
          <CardTitle>{t('instrument.transactions')}</CardTitle>
        </CardHeader>
        <CardContent className="px-0 pb-1 md:px-0 md:pb-0">
          {isInitialLoading ? (
            <div className="px-3.5 md:px-5 md:pb-5">
              <Skeleton className="h-32 w-full" />
            </div>
          ) : sortedTransactions.length === 0 ? (
            <EmptyState title={t('instrument.noTransactions')} />
          ) : (
            <>
              {/* Desktop Single-Line Sortable Table (>= 768px) */}
              <div className="hidden md:block overflow-x-auto border-t border-border">
                <table className="w-full text-sm border-collapse">
                  <thead>
                    <tr className="border-b border-border bg-surface-subtle text-xs">
                      {(
                        [
                          { field: 'date', label: t('transactions.date'), align: 'left' },
                          { field: 'type', label: t('transactions.type'), align: 'left' },
                          { field: 'portfolio', label: t('transactions.portfolio'), align: 'left' },
                          { field: 'account', label: t('transactions.cashAccount'), align: 'left' },
                          { field: 'shares', label: t('transactions.shares'), align: 'right' },
                          { field: 'fees', label: t('transactions.fees'), align: 'right' },
                          { field: 'taxes', label: t('transactions.taxes'), align: 'right' },
                          { field: 'amount', label: t('transactions.amount'), align: 'right' },
                        ] as const
                      ).map(({ field, label, align }) => {
                        const active = txSortBy === field;
                        return (
                          <th
                            key={field}
                            scope="col"
                            className={`px-4 py-2.5 font-medium whitespace-nowrap ${
                              active ? 'text-fg' : 'text-fg-muted'
                            } ${align === 'right' ? 'text-right' : 'text-left'}`}
                          >
                            <button
                              type="button"
                              onClick={() => handleTxSort(field)}
                              className={`inline-flex items-center gap-1 hover:text-fg transition-colors cursor-pointer ${
                                align === 'right' ? 'flex-row-reverse' : ''
                              }`}
                            >
                              <span>{label}</span>
                              {active ? (
                                txSortDir === 'asc' ? (
                                  <ArrowUp className="h-3.5 w-3.5 text-accent" />
                                ) : (
                                  <ArrowDown className="h-3.5 w-3.5 text-accent" />
                                )
                              ) : (
                                <ArrowUpDown className="h-3 w-3 opacity-50" />
                              )}
                            </button>
                          </th>
                        );
                      })}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {sortedTransactions.map((tx) => (
                      <tr key={tx.uuid} className="hover:bg-surface-hover transition-colors">
                        <td className="px-4 py-2.5 tabular-nums text-fg-muted whitespace-nowrap">
                          {formatDate(tx.date, locale)}
                        </td>
                        <td className="px-4 py-2.5 whitespace-nowrap">
                          <TransactionBadge type={tx.type} />
                        </td>
                        <td className="px-4 py-2.5 text-xs text-fg-muted max-w-[180px] truncate">
                          {tx.portfolioName || '—'}
                        </td>
                        <td className="px-4 py-2.5 text-xs text-fg-muted max-w-[180px] truncate">
                          {tx.accountName || '—'}
                        </td>
                        <td className="px-4 py-2.5 text-right tabular-nums text-fg-muted whitespace-nowrap">
                          {tx.shares !== null && tx.shares !== 0
                            ? formatShares(tx.shares, locale)
                            : '—'}
                        </td>
                        <td className="px-4 py-2.5 text-right tabular-nums text-fg-muted whitespace-nowrap">
                          {tx.fees > 0 ? formatCurrency(tx.fees, tx.currency, locale) : '—'}
                        </td>
                        <td className="px-4 py-2.5 text-right tabular-nums text-fg-muted whitespace-nowrap">
                          {tx.taxes > 0 ? formatCurrency(tx.taxes, tx.currency, locale) : '—'}
                        </td>
                        <td className="px-4 py-2.5 text-right font-medium tabular-nums text-fg whitespace-nowrap">
                          {formatCurrency(tx.amount, tx.currency, locale)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Mobile Compact 2-Line List (< 768px) */}
              <div className="md:hidden divide-y divide-border">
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
          )}
        </CardContent>
      </Card>
    </div>
  );
}
