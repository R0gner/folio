import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronRight, Coins, Receipt, Wallet } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { DividendBarChart } from '@/components/charts/DividendBarChart';
import { KpiCard } from '@/components/domain/KpiCard';
import { EmptyState, ErrorBanner } from '@/components/domain/StateFeedback';
import { TimeframeBar } from '@/components/domain/TimeframeBar';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { Skeleton } from '@/components/ui/Skeleton';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useDividendsQuery } from '@/hooks/useQueries';
import { saveRouteScroll, useScrollRestoration } from '@/hooks/useScrollRestoration';
import { formatCurrency, formatDate } from '@/lib/format';

export function DividendsPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { currency, locale, dateRange } = usePortfolio();
  const [groupMode, setGroupMode] = useState<'monthly' | 'annual'>('monthly');

  const dividendsQuery = useDividendsQuery(dateRange);
  const data = dividendsQuery.data;
  const activeCurrency = data?.currency ?? currency;

  useScrollRestoration(Boolean(dividendsQuery.data));

  const isInitialLoading = !dividendsQuery.data && dividendsQuery.isPending;

  const hasInterest = (data?.totalInterest ?? 0) > 0;

  if (dividendsQuery.isError) {
    return (
      <div className="p-3.5 md:p-0">
        <ErrorBanner
          message={dividendsQuery.error instanceof Error ? dividendsQuery.error.message : undefined}
          onRetry={() => void dividendsQuery.refetch()}
        />
      </div>
    );
  }

  return (
    <div className="space-y-0 md:space-y-5">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-2 px-2.5 py-2 md:p-0 border-b border-border md:border-none bg-surface md:bg-transparent">
        <h1 className="hidden md:block text-xl font-semibold tracking-tight text-fg">
          {t('dividends.title')}
        </h1>
        <TimeframeBar className="w-full md:w-auto" />
      </div>

      {/* Dividend KPIs */}
      <section
        aria-label={t('dividends.title')}
        className="grid grid-cols-2 sm:grid-cols-3 gap-px bg-border border-b border-border md:bg-transparent md:border-none md:gap-4"
      >
        <KpiCard
          label={t('dividends.totalDividends')}
          value={formatCurrency(data?.totalDividends, activeCurrency, locale)}
          subValue={
            hasInterest
              ? `${t('dividends.interestLabel')} ${formatCurrency(data?.totalInterest, activeCurrency, locale)}`
              : undefined
          }
          trend="positive"
          icon={<Coins className="h-4 w-4" />}
          loading={isInitialLoading}
          className="col-span-2 sm:col-span-1"
        />
        <KpiCard
          label={t('dividends.totalTaxes')}
          value={formatCurrency(data?.totalTaxes, activeCurrency, locale)}
          icon={<Receipt className="h-4 w-4" />}
          loading={isInitialLoading}
        />
        <KpiCard
          label={t('dividends.netDividends')}
          value={formatCurrency(data?.netEarnings, activeCurrency, locale)}
          trend={data && data.netEarnings > 0 ? 'positive' : 'neutral'}
          icon={<Wallet className="h-4 w-4" />}
          loading={isInitialLoading}
        />
      </section>

      {/* Stacked Bar Chart with Crisp Inline Legend */}
      <Card bleed className="border-t-0 md:border-t">
        <CardHeader>
          <div className="flex flex-wrap items-center gap-3">
            <CardTitle>{t('dividends.chartTitle')}</CardTitle>
            <div className="flex items-center gap-3 text-xs text-fg-muted">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-positive" aria-hidden="true" />
                {t('dividends.dividendsLabel')}
              </span>
              {hasInterest && (
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-accent" aria-hidden="true" />
                  {t('dividends.interestLabel')}
                </span>
              )}
            </div>
          </div>

          <div
            role="group"
            aria-label={t('dividends.chartTitle')}
            className="inline-flex rounded-lg border border-border bg-bg p-0.5"
          >
            <button
              type="button"
              onClick={() => setGroupMode('monthly')}
              aria-pressed={groupMode === 'monthly'}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                groupMode === 'monthly'
                  ? 'bg-surface text-fg shadow-xs'
                  : 'text-fg-muted hover:text-fg'
              }`}
            >
              {t('dividends.monthly')}
            </button>
            <button
              type="button"
              onClick={() => setGroupMode('annual')}
              aria-pressed={groupMode === 'annual'}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                groupMode === 'annual'
                  ? 'bg-surface text-fg shadow-xs'
                  : 'text-fg-muted hover:text-fg'
              }`}
            >
              {t('dividends.annual')}
            </button>
          </div>
        </CardHeader>
        <CardContent
          className={`px-1 pb-2.5 md:px-4 md:pb-4 transition-opacity duration-150 ${
            dividendsQuery.isPlaceholderData ? 'opacity-80' : 'opacity-100'
          }`}
        >
          {isInitialLoading ? (
            <div className="px-2 md:px-0">
              <Skeleton className="h-[260px] w-full" />
            </div>
          ) : data && (data.byMonth.length > 0 || data.byYear.length > 0) ? (
            <DividendBarChart
              mode={groupMode}
              byMonth={data.byMonth}
              byYear={data.byYear}
              currency={activeCurrency}
              className="h-[250px] sm:h-[300px]"
            />
          ) : (
            <EmptyState title={t('dividends.empty')} />
          )}
        </CardContent>
      </Card>

      {/* Breakdown by Security — Full-row clickable (>= 44px) with chevron */}
      <Card bleed className="border-t-0 md:border-t">
        <CardHeader>
          <CardTitle>{t('dividends.breakdownTitle')}</CardTitle>
        </CardHeader>
        <CardContent className="px-0 pb-1 md:px-5 md:pb-5">
          {isInitialLoading ? (
            <div className="space-y-2 px-3.5 md:px-0">
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
            </div>
          ) : !data || data.bySecurity.length === 0 ? (
            <EmptyState title={t('dividends.empty')} />
          ) : (
            <div className="divide-y divide-border">
              {data.bySecurity.map((sec) => (
                <div
                  key={sec.securityUuid}
                  role="link"
                  tabIndex={0}
                  aria-label={sec.name}
                  onClick={() => {
                    saveRouteScroll('/dividends');
                    navigate(`/securities/${sec.securityUuid}`, { state: { fromTab: '/dividends' } });
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      saveRouteScroll('/dividends');
                      navigate(`/securities/${sec.securityUuid}`, { state: { fromTab: '/dividends' } });
                    }
                  }}
                  className="flex items-center justify-between gap-2.5 min-h-[52px] py-2.5 px-3.5 md:px-2 md:-mx-2 md:rounded-lg hover:bg-surface-hover active:bg-surface-hover transition-colors cursor-pointer"
                >
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium text-fg truncate">{sec.name}</div>
                    <div className="text-xs text-fg-muted truncate tabular-nums">
                      {sec.paymentsCount} {t('dividends.payments')}
                      {sec.lastPaymentDate ? ` · ${formatDate(sec.lastPaymentDate, locale)}` : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-sm font-semibold tabular-nums text-positive whitespace-nowrap">
                      {formatCurrency(sec.totalAmount, activeCurrency, locale)}
                    </span>
                    <ChevronRight className="h-4 w-4 text-fg-subtle shrink-0" aria-hidden="true" />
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
