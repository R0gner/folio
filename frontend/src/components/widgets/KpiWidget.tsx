import { Hash } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { KpiCard } from '@/components/domain/KpiCard';
import { useLiveTotal } from '@/hooks/useLive';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useOverviewQuery } from '@/hooks/useQueries';
import { KPI_METRICS, kpiFigure, type KpiMetric } from '@/lib/kpiMetrics';
import { selectValue, type WidgetContentProps, type WidgetDefinition, type WidgetOptions } from './widget';

const OPTIONS: WidgetDefinition['options'] = [
  {
    kind: 'select',
    key: 'metric',
    labelKey: 'dashboards.options.metric',
    choices: KPI_METRICS.map((value) => ({ value, labelKey: `dashboards.kpis.${value}` })),
    fallback: 'totalValue',
  },
];

const metricOf = (options: WidgetOptions) => selectValue({ options: OPTIONS }, options, 'metric') as KpiMetric;

function KpiContent({ options, title, aside }: WidgetContentProps) {
  const { t } = useTranslation();
  const { locale } = usePortfolio();
  const { data: report } = useOverviewQuery();
  const { time: quoteTime } = useLiveTotal();
  return (
    <KpiCard
      label={title}
      aside={aside}
      {...(report ? kpiFigure(metricOf(options), { report, locale, t, quoteTime }) : { value: '' })}
      loading={!report}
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
  placeholderClassName: 'min-h-[92px] md:min-h-[106px]',
  defaultTitle: (options, t) => t(`dashboards.kpis.${metricOf(options)}`),
  useReport: useOverviewQuery,
  Content: KpiContent,
};
