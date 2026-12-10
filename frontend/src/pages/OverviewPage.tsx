import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import * as Dialog from '@radix-ui/react-dialog';
import {
  ArrowRight,
  Banknote,
  ChevronRight,
  Maximize2,
  Percent,
  TrendingUp,
  X,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { DonutChart } from '@/components/charts/DonutChart';
import { CHART_PALETTE, dismissAllChartTooltips } from '@/components/charts/EChart';
import { PerformanceChart } from '@/components/charts/PerformanceChart';
import { DrilldownDonut } from '@/components/domain/DrilldownDonut';
import { KpiCard } from '@/components/domain/KpiCard';
import { EmptyState, ErrorBanner } from '@/components/domain/StateFeedback';
import { TIMEFRAMES, TimeframeBar } from '@/components/domain/TimeframeBar';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/Select';
import { Skeleton } from '@/components/ui/Skeleton';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import {
  useHoldingsQuery,
  useOverviewQuery,
  usePerformanceQuery,
  useTaxonomiesQuery,
} from '@/hooks/useQueries';
import { saveRouteScroll, useScrollRestoration } from '@/hooks/useScrollRestoration';
import { formatCurrency, formatDate, formatPercent } from '@/lib/format';

export function OverviewPage() {
  const { t } = useTranslation();
  const {
    currency,
    locale,
    timeframe,
    setTimeframe,
    setSelectedTaxonomyId,
    resolveActiveTaxonomy,
  } = usePortfolio();
  const [chartMode, setChartMode] = useState<'percent' | 'value'>('value');
  const [fullscreenOpen, setFullscreenOpen] = useState(false);

  const overviewQuery = useOverviewQuery();
  const performanceQuery = usePerformanceQuery();
  const holdingsQuery = useHoldingsQuery(false);
  const taxonomiesQuery = useTaxonomiesQuery();

  useScrollRestoration(Boolean(overviewQuery.data && holdingsQuery.data));

  const overviewInitialLoading = !overviewQuery.data && overviewQuery.isPending;
  const performanceInitialLoading = !performanceQuery.data && performanceQuery.isPending;
  const holdingsInitialLoading = !holdingsQuery.data && holdingsQuery.isPending;

  const kpis = overviewQuery.data?.kpis;
  const overviewAllocation = overviewQuery.data?.allocation;
  const activeCurrency = overviewQuery.data?.currency ?? currency;

  const taxonomies = useMemo(
    () => taxonomiesQuery.data?.taxonomies ?? [],
    [taxonomiesQuery.data],
  );

  const selectedTaxonomy = useMemo(
    () => resolveActiveTaxonomy(taxonomies),
    [resolveActiveTaxonomy, taxonomies],
  );

  const allocationTitle =
    selectedTaxonomy?.name || overviewAllocation?.taxonomyName || t('overview.allocationChart');

  const topHoldings = (holdingsQuery.data?.holdings ?? []).slice(0, 6);

  const hasMeaningfulDayChange =
    kpis?.dayChange !== null &&
    kpis?.dayChange !== undefined &&
    Math.abs(kpis.dayChange) >= 0.005;

  const totalValueSub = hasMeaningfulDayChange
    ? `${formatCurrency(kpis.dayChange, activeCurrency, locale, { signed: true })} (${formatPercent(kpis.dayChangePct, locale, { signed: true, isRatio: true })})`
    : overviewQuery.data?.to
      ? t('overview.asOf', { date: formatDate(overviewQuery.data.to, locale) })
      : undefined;

  if (overviewQuery.isError) {
    return (
      <div className="p-3.5 md:p-0">
        <ErrorBanner
          message={overviewQuery.error instanceof Error ? overviewQuery.error.message : undefined}
          onRetry={() => {
            void overviewQuery.refetch();
            void performanceQuery.refetch();
            void holdingsQuery.refetch();
            void taxonomiesQuery.refetch();
          }}
        />
      </div>
    );
  }

  return (
    <div className="space-y-3 md:space-y-5">
      <h1 className="hidden md:block text-xl font-semibold tracking-tight text-fg">
        {t('overview.title')}
      </h1>

      {/* Cohesive Scalable-Style Hero Performance Module */}
      <section
        aria-label={t('overview.performanceChart')}
        className="bg-surface border-b border-border md:rounded-xl md:border overflow-hidden"
      >
        {/* Compact Centered Hero Total Value */}
        <div className="px-4 pt-4 pb-3 md:pt-5 md:pb-4 text-center border-b border-border">
          <div className="text-[11px] font-medium uppercase tracking-wider text-fg-muted">
            {t('overview.totalValue')}
          </div>
          {overviewInitialLoading ? (
            <div className="mt-1.5 flex flex-col items-center gap-1.5">
              <Skeleton className="h-9 w-40" />
              <Skeleton className="h-3.5 w-24" />
            </div>
          ) : (
            <>
              <div className="mt-0.5 text-3xl sm:text-4xl font-bold tracking-tight tabular-nums text-fg">
                {formatCurrency(kpis?.totalValue, activeCurrency, locale)}
              </div>
              {totalValueSub && (
                <div className="mt-0.5 text-xs text-fg-muted tabular-nums">{totalValueSub}</div>
              )}
            </>
          )}
        </div>

        {/* Compact Symmetrical 2x2 (4-col desktop) Period KPI Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-border border-b border-border">
          <KpiCard
            label={t('overview.totalGain')}
            value={formatCurrency(kpis?.absoluteGain, activeCurrency, locale, { signed: true })}
            subValue={
              kpis
                ? `${t('overview.investedShort')} ${formatCurrency(kpis.investedCapital, activeCurrency, locale)}`
                : undefined
            }
            trend={
              kpis
                ? kpis.absoluteGain > 0
                  ? 'positive'
                  : kpis.absoluteGain < 0
                    ? 'negative'
                    : 'neutral'
                : 'neutral'
            }
            icon={<TrendingUp className="h-3.5 w-3.5" />}
            loading={overviewInitialLoading}
            className="py-2.5 px-3 md:rounded-none md:border-none"
          />
          <KpiCard
            label={t('overview.ttwror')}
            value={formatPercent(kpis?.ttwror, locale, { signed: true, isRatio: true })}
            subValue={
              kpis?.ttwrorAnnualized !== null && kpis?.ttwrorAnnualized !== undefined
                ? `${formatPercent(kpis.ttwrorAnnualized, locale, { signed: true, isRatio: true })} p.a.`
                : undefined
            }
            trend={
              kpis?.ttwror !== null && kpis?.ttwror !== undefined
                ? kpis.ttwror > 0
                  ? 'positive'
                  : kpis.ttwror < 0
                    ? 'negative'
                    : 'neutral'
                : 'neutral'
            }
            icon={<Percent className="h-3.5 w-3.5" />}
            loading={overviewInitialLoading}
            className="py-2.5 px-3 md:rounded-none md:border-none"
          />
          <KpiCard
            label={t('overview.irr')}
            value={formatPercent(kpis?.irr, locale, { signed: true, isRatio: true })}
            subValue={
              kpis?.maxDrawdown !== null && kpis?.maxDrawdown !== undefined
                ? `DD ${formatPercent(kpis.maxDrawdown, locale, { isRatio: true })}`
                : undefined
            }
            trend={
              kpis?.irr !== null && kpis?.irr !== undefined
                ? kpis.irr > 0
                  ? 'positive'
                  : kpis.irr < 0
                    ? 'negative'
                    : 'neutral'
                : 'neutral'
            }
            icon={<Percent className="h-3.5 w-3.5" />}
            loading={overviewInitialLoading}
            className="py-2.5 px-3 md:rounded-none md:border-none"
          />
          <KpiCard
            label={t('overview.cash')}
            value={formatCurrency(kpis?.cashValue, activeCurrency, locale)}
            subValue={
              kpis
                ? `${t('overview.dividendsShort')} ${formatCurrency(kpis.dividends, activeCurrency, locale)}`
                : undefined
            }
            icon={<Banknote className="h-3.5 w-3.5" />}
            loading={overviewInitialLoading}
            className="py-2.5 px-3 md:rounded-none md:border-none"
          />
        </div>

        {/* Performance Chart Header + Canvas + Inline Timeframe Pills */}
        <div className="flex items-center justify-between gap-2 px-3.5 pt-2.5 pb-1 md:px-5 md:pt-3.5">
          <div
            role="group"
            aria-label={t('overview.performanceChart')}
            className="inline-flex rounded-lg border border-border bg-bg p-0.5"
          >
            <button
              type="button"
              onClick={() => setChartMode('percent')}
              aria-pressed={chartMode === 'percent'}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                chartMode === 'percent'
                  ? 'bg-surface text-fg shadow-xs'
                  : 'text-fg-muted hover:text-fg'
              }`}
            >
              {t('overview.performanceModePercent')}
            </button>
            <button
              type="button"
              onClick={() => setChartMode('value')}
              aria-pressed={chartMode === 'value'}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                chartMode === 'value'
                  ? 'bg-surface text-fg shadow-xs'
                  : 'text-fg-muted hover:text-fg'
              }`}
            >
              {t('overview.performanceModeValue')}
            </button>
          </div>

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
                  {t('overview.performanceChart')}
                </Dialog.Title>

                {/* Portrait (<640px & portrait): 2 Clean Rows (Zero horizontal scroll) */}
                <div className="flex flex-col sm:hidden landscape:hidden border-b border-border bg-surface shrink-0">
                  <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-border/60">
                    <span className="text-sm font-semibold text-fg truncate">
                      {t('overview.performanceChart')}
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <div className="inline-flex rounded-lg border border-border bg-bg p-0.5">
                        <button
                          type="button"
                          onClick={() => setChartMode('percent')}
                          aria-pressed={chartMode === 'percent'}
                          className={`px-2 py-0.5 text-xs font-medium rounded-md cursor-pointer ${
                            chartMode === 'percent' ? 'bg-accent/15 text-accent' : 'text-fg-muted'
                          }`}
                        >
                          {t('overview.performanceModePercent')}
                        </button>
                        <button
                          type="button"
                          onClick={() => setChartMode('value')}
                          aria-pressed={chartMode === 'value'}
                          className={`px-2 py-0.5 text-xs font-medium rounded-md cursor-pointer ${
                            chartMode === 'value' ? 'bg-accent/15 text-accent' : 'text-fg-muted'
                          }`}
                        >
                          {t('overview.performanceModeValue')}
                        </button>
                      </div>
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
                <div className="hidden sm:flex landscape:flex h-11 px-2 border-b border-border items-center justify-between gap-1.5 shrink-0 bg-surface">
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

                  <div className="flex items-center gap-1.5 shrink-0">
                    <div className="inline-flex rounded-lg border border-border bg-bg p-0.5">
                      <button
                        type="button"
                        onClick={() => setChartMode('percent')}
                        aria-pressed={chartMode === 'percent'}
                        className={`px-2 py-0.5 text-xs font-medium rounded-md cursor-pointer ${
                          chartMode === 'percent' ? 'bg-accent/15 text-accent' : 'text-fg-muted'
                        }`}
                      >
                        {t('overview.performanceModePercent')}
                      </button>
                      <button
                        type="button"
                        onClick={() => setChartMode('value')}
                        aria-pressed={chartMode === 'value'}
                        className={`px-2 py-0.5 text-xs font-medium rounded-md cursor-pointer ${
                          chartMode === 'value' ? 'bg-accent/15 text-accent' : 'text-fg-muted'
                        }`}
                      >
                        {t('overview.performanceModeValue')}
                      </button>
                    </div>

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
                  {performanceQuery.data && performanceQuery.data.series.length > 0 ? (
                    <PerformanceChart
                      series={performanceQuery.data.series}
                      mode={chartMode}
                      currency={performanceQuery.data.currency}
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

        <div
          className={`px-1 md:px-4 transition-opacity duration-150 ${
            performanceQuery.isPlaceholderData ? 'opacity-80' : 'opacity-100'
          }`}
        >
          {performanceInitialLoading ? (
            <div className="px-2.5 py-2 md:px-0">
              <Skeleton className="h-[240px] w-full" />
            </div>
          ) : performanceQuery.data && performanceQuery.data.series.length > 0 ? (
            <PerformanceChart
              series={performanceQuery.data.series}
              mode={chartMode}
              currency={performanceQuery.data.currency}
              className="h-[235px] sm:h-[290px]"
            />
          ) : (
            <EmptyState title={t('overview.noData')} />
          )}
        </div>

        {/* Inline Timeframe Pills directly below the Performance Chart */}
        <div className="px-2.5 py-2 md:px-5 md:py-3 border-t border-border/60 flex justify-center md:justify-start">
          <TimeframeBar className="w-full md:w-auto" />
        </div>
      </section>

      {/* Secondary Modules (Clearly separated below Hero): Allocation Donut + Top Holdings */}
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-3 md:gap-5">
        {/* Allocation Donut Chart with Multi-Level Drill-Down + Shared Quick Taxonomy Switcher */}
        <Card bleed className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="truncate">{allocationTitle}</CardTitle>
            {taxonomies.length > 1 && selectedTaxonomy && (
              <Select value={selectedTaxonomy.id} onValueChange={setSelectedTaxonomyId}>
                <SelectTrigger
                  aria-label={t('overview.allocationTaxonomy')}
                  className="h-8 max-w-[150px] text-xs"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {taxonomies.map((tax) => (
                    <SelectItem key={tax.id} value={tax.id}>
                      {tax.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </CardHeader>
          <CardContent>
            {overviewInitialLoading && !taxonomiesQuery.data ? (
              <Skeleton className="h-[250px] w-full" />
            ) : selectedTaxonomy ? (
              <DrilldownDonut
                taxonomy={selectedTaxonomy}
                currency={activeCurrency}
                chartClassName="h-[200px]"
                maxLegendItems={8}
              />
            ) : overviewAllocation && overviewAllocation.slices.length > 0 ? (
              <div className="space-y-3">
                <DonutChart
                  slices={overviewAllocation.slices}
                  currency={activeCurrency}
                  ariaLabel={allocationTitle}
                  className="h-[200px]"
                  centerValue={formatCurrency(kpis?.totalValue, activeCurrency, locale)}
                  centerLabel={t('common.total')}
                />
                <ul className="space-y-1.5 max-h-[140px] overflow-y-auto pr-1">
                  {overviewAllocation.slices.slice(0, 6).map((slice, idx) => (
                    <li
                      key={slice.id}
                      className="flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="h-2.5 w-2.5 rounded-full shrink-0"
                          style={{
                            backgroundColor:
                              slice.color || CHART_PALETTE[idx % CHART_PALETTE.length],
                          }}
                        />
                        <span className="truncate text-fg">{slice.name}</span>
                      </div>
                      <span className="tabular-nums text-fg-muted shrink-0">
                        {formatPercent(slice.weight, locale, { isRatio: true, fractionDigits: 1 })}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <EmptyState title={t('overview.noData')} />
            )}
          </CardContent>
        </Card>

        {/* Top Holdings Snapshot — Full-row clickable (>= 44px) with chevron */}
        <Card bleed className="lg:col-span-3">
          <CardHeader>
            <CardTitle>{t('overview.topHoldings')}</CardTitle>
            <Button variant="ghost" size="sm" asChild>
              <Link to="/holdings">
                {t('overview.viewAllHoldings')}
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </Button>
          </CardHeader>
          <CardContent className="px-0 pb-1 md:px-5 md:pb-5">
            {holdingsInitialLoading ? (
              <div className="space-y-2 px-3.5 md:px-0">
                <Skeleton className="h-12 w-full" />
                <Skeleton className="h-12 w-full" />
                <Skeleton className="h-12 w-full" />
              </div>
            ) : topHoldings.length === 0 ? (
              <EmptyState title={t('holdings.empty')} />
            ) : (
              <div className="divide-y divide-border">
                {topHoldings.map((h) => (
                  <Link
                    key={h.securityUuid}
                    to={`/securities/${h.securityUuid}`}
                    state={{ fromTab: '/' }}
                    onClick={() => saveRouteScroll('/')}
                    className="flex items-center justify-between gap-2.5 min-h-[52px] py-2.5 px-3.5 md:px-2 md:-mx-2 md:rounded-lg hover:bg-surface-hover active:bg-surface-hover transition-colors"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-medium text-fg truncate">{h.name}</div>
                      <div className="text-xs text-fg-muted truncate">
                        {h.ticker || h.isin || h.securityCurrency} ·{' '}
                        {formatPercent(h.weight, locale, { isRatio: true, fractionDigits: 1 })}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <div className="text-right">
                        <div className="text-sm font-semibold tabular-nums text-fg">
                          {formatCurrency(h.marketValue, activeCurrency, locale)}
                        </div>
                        <div className="mt-0.5">
                          <Badge
                            variant={
                              h.unrealizedGain > 0
                                ? 'positive'
                                : h.unrealizedGain < 0
                                  ? 'negative'
                                  : 'default'
                            }
                            className="tabular-nums"
                          >
                            {formatPercent(h.unrealizedGainPct, locale, {
                              signed: true,
                              isRatio: true,
                            })}
                          </Badge>
                        </div>
                      </div>
                      <ChevronRight className="h-4 w-4 text-fg-subtle shrink-0" aria-hidden="true" />
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
