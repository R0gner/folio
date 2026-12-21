import { Banknote, Percent, TrendingUp } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { KpiCard } from '@/components/domain/KpiCard';
import { Skeleton } from '@/components/ui/Skeleton';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useOverviewQuery } from '@/hooks/useQueries';
import { formatCurrency, formatDate, formatIrr, formatPercent } from '@/lib/format';

/** Total value with the period's key figures below it (two per row on phones, four on wide screens). */
export function OverviewKpis() {
  const { t } = useTranslation();
  const { currency, locale } = usePortfolio();
  const overviewQuery = useOverviewQuery();

  const overviewInitialLoading = !overviewQuery.data && overviewQuery.isPending;
  const kpis = overviewQuery.data?.kpis;
  const activeCurrency = overviewQuery.data?.currency ?? currency;

  const hasMeaningfulDayChange =
    kpis?.dayChange !== null &&
    kpis?.dayChange !== undefined &&
    Math.abs(kpis.dayChange) >= 0.005;

  const totalValueSub = hasMeaningfulDayChange
    ? `${formatCurrency(kpis.dayChange, activeCurrency, locale, { signed: true })} (${formatPercent(kpis.dayChangePct, locale, { signed: true, isRatio: true })})`
    : overviewQuery.data?.to
      ? t('overview.asOf', { date: formatDate(overviewQuery.data.to, locale) })
      : undefined;

  return (
    <>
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
              ? `${formatIrr(kpis.ttwrorAnnualized, locale)} p.a.`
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
          value={formatIrr(kpis?.irr, locale)}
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
    </>
  );
}
