import { useState } from 'react';
import { Banknote, Percent, type LucideIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { OverviewResponse } from '@/api/types';
import { KpiCard } from '@/components/domain/KpiCard';
import { LiveGapsSheet } from '@/components/domain/LiveGaps';
import { Skeleton } from '@/components/ui/Skeleton';
import { useLiveTotal } from '@/hooks/useLive';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useOverviewQuery } from '@/hooks/useQueries';
import { dayChange } from '@/lib/dayChange';
import { formatDate } from '@/lib/format';
import { kpiFigure, type KpiMetric } from '@/lib/kpiMetrics';
import { PERFORMANCE_PATH } from '@/lib/routes';

const PERIOD_KPIS: { metric: KpiMetric; labelKey: string; icon?: LucideIcon; to?: string }[] = [
  { metric: 'absoluteGain', labelKey: 'overview.totalGain', to: PERFORMANCE_PATH },
  { metric: 'ttwror', labelKey: 'overview.ttwror', icon: Percent },
  { metric: 'irr', labelKey: 'overview.irr', icon: Percent },
  { metric: 'cashValue', labelKey: 'overview.cash', icon: Banknote },
];

/** The day under the total value: `−€132.95 (−0.14%) · 14:30 · 3 without live quote`, or the day the value is of. */
function DayChangeLine({ report }: { report: OverviewResponse }) {
  const { t } = useTranslation();
  const { locale } = usePortfolio();
  const { time, gaps } = useLiveTotal();
  const [gapsOpen, setGapsOpen] = useState(false);
  const day = dayChange(report.kpis, report.currency, locale, time);
  const amount = report.kpis.dayChange;
  return (
    <div className="mt-0.5 text-xs text-fg-muted tabular-nums">
      {day ? (
        <span className={amount > 0 ? 'text-positive' : amount < 0 ? 'text-negative' : undefined}>{day.change}</span>
      ) : (
        t('overview.asOf', { date: formatDate(report.to, locale) })
      )}
      {day?.when && ` · ${day.when}`}
      {day?.isToday && gaps.length > 0 && (
        <>
          {' · '}
          <button
            type="button"
            onClick={() => setGapsOpen(true)}
            className="relative rounded-xs underline decoration-dotted underline-offset-2 cursor-pointer hover:text-fg focus:outline-none focus-visible:ring-1 focus-visible:ring-accent tap:after:absolute tap:after:-inset-x-2 tap:after:-inset-y-3.5 tap:after:content-['']"
          >
            {t('live.gapCount', { count: gaps.length })}
          </button>
        </>
      )}
      <LiveGapsSheet gaps={gaps} open={gapsOpen} onOpenChange={setGapsOpen} />
    </div>
  );
}

/** Total value with the period's key figures below it (two per row on phones, four on wide screens). */
export function OverviewKpis() {
  const { t } = useTranslation();
  const { locale } = usePortfolio();
  const overviewQuery = useOverviewQuery();

  const overviewInitialLoading = !overviewQuery.data && overviewQuery.isPending;
  const report = overviewQuery.data;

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
              {report ? kpiFigure('totalValue', { report, locale, t }).value : '—'}
            </div>
            {report && <DayChangeLine report={report} />}
          </>
        )}
      </div>

      {/* Compact Symmetrical 2x2 (4-col desktop) Period KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-border border-b border-border">
        {PERIOD_KPIS.map(({ metric, labelKey, icon: Icon, to }) => (
          <KpiCard
            key={metric}
            label={t(labelKey)}
            {...(report ? kpiFigure(metric, { report, locale, t }) : { value: '—' })}
            icon={Icon && <Icon className="h-3.5 w-3.5" />}
            to={to}
            loading={overviewInitialLoading}
            className="py-2.5 px-3 md:rounded-none md:border-none"
          />
        ))}
      </div>
    </>
  );
}
