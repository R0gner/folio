import { useEffect, useMemo } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  BUY_MARKER_COLOR,
  PriceHistoryChart,
  SELL_MARKER_COLOR,
} from '@/components/charts/PriceHistoryChart';
import { KpiCard } from '@/components/domain/KpiCard';
import { EmptyState, ErrorBanner } from '@/components/domain/StateFeedback';
import { TimeframeBar } from '@/components/domain/TimeframeBar';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { Skeleton } from '@/components/ui/Skeleton';
import { TransactionBadge } from '@/components/ui/TransactionBadge';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useInstrumentDetailQuery } from '@/hooks/useQueries';
import { formatCurrency, formatDate, formatPercent, formatShares } from '@/lib/format';

export function InstrumentDetailPage() {
  const { uuid } = useParams<{ uuid: string }>();
  const navigate = useNavigate();
  const { t } = useTranslation();
  const { currency, locale, setDetailTitle } = usePortfolio();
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

      {/* Price History Chart with Buy/Sell Markers & Inline Timeframe Pills */}
      <Card bleed className="border-t-0 md:border-t">
        <CardHeader>
          <CardTitle>{t('instrument.priceHistory')}</CardTitle>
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

      {/* Instrument Transactions (unified TransactionBadge) */}
      <Card bleed className="border-t-0 md:border-t">
        <CardHeader>
          <CardTitle>{t('instrument.transactions')}</CardTitle>
        </CardHeader>
        <CardContent className="px-0 pb-1 md:px-5 md:pb-5">
          {isInitialLoading ? (
            <div className="px-3.5 md:px-0">
              <Skeleton className="h-32 w-full" />
            </div>
          ) : !data || data.transactions.length === 0 ? (
            <EmptyState title={t('instrument.noTransactions')} />
          ) : (
            <div className="divide-y divide-border">
              {data.transactions.map((tx) => (
                <div
                  key={tx.uuid}
                  className="flex items-center justify-between gap-3 py-2.5 px-3.5 md:px-0 text-sm"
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
          )}
        </CardContent>
      </Card>
    </div>
  );
}
