import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { DrawdownChart } from '@/components/charts/DrawdownChart';
import { ShowMaxPerformance } from '@/components/domain/ShowMax';
import { ListSkeleton, QueryState } from '@/components/ui/QueryState';
import { Skeleton } from '@/components/ui/Skeleton';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useRiskQuery } from '@/hooks/useQueries';
import { RiskFreeRateButton } from '@/components/domain/RiskFreeRate';
import { cn } from '@/lib/cn';
import { RISK_METRICS, riskFigure, type RiskFigure, type RiskMetric } from '@/lib/riskMetrics';

/** Drawdown over the period and the risk figures, each with a sentence that says what it means. */
export function Risk() {
  const { t } = useTranslation();
  const { locale } = usePortfolio();
  const query = useRiskQuery();
  return (
    <QueryState
      query={query}
      loading={
        <div className="px-3.5 pb-3.5 md:px-5 md:pb-5">
          <Skeleton className="h-[180px] w-full sm:h-[220px]" />
          <ListSkeleton rows={4} rowClassName="h-16" className="mt-3" />
        </div>
      }
      isEmpty={(report) => report.series.length === 0}
      emptyTitle={t('performance.monthlyEmpty')}
      emptyAction={<ShowMaxPerformance />}
      errorClassName="p-3.5 md:px-5 md:pb-5 md:pt-0"
    >
      {(report) => (
        <div className={cn('@container transition-opacity duration-150', query.isPlaceholderData && 'opacity-80')}>
          <div className="px-1 md:px-4">
            <DrawdownChart series={report.series} className="h-[180px] sm:h-[220px]" />
          </div>
          <RiskFigureList
            className="mt-2"
            metrics={RISK_METRICS}
            figureOf={(metric) => riskFigure(metric, { figures: report.figures, currency: report.currency, locale, t })}
            noteAction={(metric) => metric === 'sharpeRatio' && <RiskFreeRateButton rate={report.figures.riskFreeRate} />}
          />
        </div>
      )}
    </QueryState>
  );
}

/** Risk figures side by side where they fit, each with what belongs to it and a sentence that explains it. */
export function RiskFigureList<M extends RiskMetric>({
  metrics,
  figureOf,
  noteAction,
  className,
}: {
  metrics: readonly M[];
  figureOf: (metric: M) => RiskFigure;
  /** A button after the notes of a figure. */
  noteAction?: (metric: M) => ReactNode;
  className?: string;
}) {
  const { t } = useTranslation();
  return (
    <dl className={cn('grid gap-px border-t border-border bg-border @[41rem]:grid-cols-2', className)}>
      {metrics.map((metric) => {
        const { value, notes } = figureOf(metric);
        return (
          <div key={metric} className="grid grid-cols-[minmax(0,1fr)_auto] content-start items-baseline gap-x-3 bg-surface px-3.5 py-3 @[41rem]:last:odd:col-span-2 md:px-5">
            <dt className="text-sm font-medium text-fg">{t(`dashboards.kpis.${metric}`)}</dt>
            <dd className="text-base font-semibold tabular-nums text-fg">{value}</dd>
            {notes.length > 0 && (
              <dd className="col-span-2 mt-0.5 flex items-center gap-1 text-xs tabular-nums text-fg-muted">
                {notes.join(' · ')}
                {noteAction?.(metric)}
              </dd>
            )}
            <dd className="col-span-2 mt-1 text-xs text-fg-muted">{t(`figures.${metric}.what`)}</dd>
          </div>
        );
      })}
    </dl>
  );
}
