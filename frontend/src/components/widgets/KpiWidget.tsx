import { Hash } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { KpiCard } from '@/components/domain/KpiCard';
import { useLiveTotal } from '@/hooks/useLive';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useOverviewQuery, useRiskQuery } from '@/hooks/useQueries';
import { explainedBy } from '@/lib/figures';
import { KPI_METRICS, kpiFigure, type KpiFigure, type KpiMetric } from '@/lib/kpiMetrics';
import { RISK_METRICS, riskFigure, type RiskMetric } from '@/lib/riskMetrics';
import { selectValue, type WidgetContentProps, type WidgetDefinition, type WidgetOptions } from './widget';

export const KPI_FIGURES: readonly (KpiMetric | RiskMetric)[] = [...KPI_METRICS, ...RISK_METRICS];

const OPTIONS: WidgetDefinition['options'] = [
  {
    kind: 'select',
    key: 'metric',
    labelKey: 'dashboards.options.metric',
    choices: KPI_FIGURES.map((value) => ({ value, labelKey: `dashboards.kpis.${value}` })),
    fallback: 'totalValue',
  },
];

const metricOf = (options: WidgetOptions) => selectValue({ options: OPTIONS }, options, 'metric') as KpiMetric | RiskMetric;

const isRisk = (metric: KpiMetric | RiskMetric): metric is RiskMetric => RISK_METRICS.some((m) => m === metric);

/** The report behind the figure; only that one is loaded. */
function useFigureReport(options: WidgetOptions) {
  const risk = isRisk(metricOf(options));
  const overviewQuery = useOverviewQuery(undefined, !risk);
  const riskQuery = useRiskQuery(risk);
  return risk ? riskQuery : overviewQuery;
}

function KpiContent({ options, title, aside }: WidgetContentProps) {
  const { t } = useTranslation();
  const { locale } = usePortfolio();
  const metric = metricOf(options);
  const { data: overview } = useOverviewQuery(undefined, !isRisk(metric));
  const { data: risk } = useRiskQuery(isRisk(metric));
  const { time: quoteTime } = useLiveTotal();

  let figure: KpiFigure | undefined;
  if (isRisk(metric)) {
    const shown = risk && riskFigure(metric, { figures: risk.figures, currency: risk.currency, locale, t });
    figure = shown && { value: shown.value, subValue: shown.notes[0] };
  } else {
    figure = overview && kpiFigure(metric, { report: overview, locale, t, quoteTime });
  }
  return (
    <KpiCard
      label={title}
      aside={aside}
      {...(figure ?? { value: '' })}
      loading={!figure}
      className="flex-1 md:border-none"
    />
  );
}

export const kpiWidget: WidgetDefinition = {
  icon: Hash,
  group: 'figures',
  widths: [3, 4, 6],
  defaultWidth: 3,
  options: OPTIONS,
  figures: (options) => explainedBy(metricOf(options)),
  placeholderClassName: 'min-h-[92px] md:min-h-[106px]',
  defaultTitle: (options, t) => t(`dashboards.kpis.${metricOf(options)}`),
  unscoped: (options) => (metricOf(options) === 'dayChange' ? 'day' : undefined),
  useReport: useFigureReport,
  Content: KpiContent,
};
