import { ChartArea } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { CHART_PALETTE } from '@/components/charts/chartTheme';
import { TaxonomyHistoryChart, type HistoryUnit } from '@/components/charts/TaxonomyHistoryChart';
import { OverAssignedNotice } from '@/components/domain/OverAssignedNotice';
import { ShowMaxPerformance } from '@/components/domain/ShowMax';
import { CardContent } from '@/components/ui/Card';
import { QueryState } from '@/components/ui/QueryState';
import { Skeleton } from '@/components/ui/Skeleton';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useTaxonomiesQuery, useTaxonomyHistoryQuery } from '@/hooks/useQueries';
import { formatPercent } from '@/lib/format';
import { TaxonomyTile } from './TaxonomyTile';
import { reportOf, TAXONOMY_OPTION, useTaxonomyLink, useTileTaxonomy } from './useTileTaxonomy';
import { selectValue, type WidgetContentProps, type WidgetDefinition, type WidgetOptions } from './widget';

const OPTIONS: WidgetDefinition['options'] = [
  TAXONOMY_OPTION,
  {
    kind: 'select',
    key: 'unit',
    labelKey: 'dashboards.options.mode',
    choices: ['share', 'value'].map((value) => ({ value, labelKey: `taxonomies.unit.${value}` })),
    fallback: 'share',
  },
];

/** Categories named above the chart, the largest first; a tooltip names the rest. */
const NAMED = 5;

function useReport(options: WidgetOptions) {
  const taxonomy = useTileTaxonomy(options);
  return reportOf(taxonomy, useTaxonomyHistoryQuery(taxonomy.id));
}

function AllocationHistoryContent({ options, ...header }: WidgetContentProps) {
  const { t } = useTranslation();
  const { locale, timeframe } = usePortfolio();
  const taxonomy = useTileTaxonomy(options);
  const query = useTaxonomyHistoryQuery(taxonomy.id);
  const overAssigned = useTaxonomiesQuery().data?.taxonomies.find((tax) => tax.id === taxonomy.id)?.overAssigned;
  return (
    <TaxonomyTile taxonomy={taxonomy} {...header}>
      <CardContent className="px-1 pb-2.5 md:px-4 md:pb-4">
        <QueryState
          query={query}
          loading={<Skeleton className="h-[280px] w-full" />}
          isEmpty={(h) => h.dates.length === 0 || h.categories.length === 0}
          emptyTitle={t(timeframe === 'MAX' ? 'overview.noData' : 'performance.monthlyEmpty')}
          emptyAction={<ShowMaxPerformance />}
        >
          {({ dates, categories, currency }) => {
            const latest = categories
              .map(({ id, name, color, weights }, i) => ({ id, name, color: color || CHART_PALETTE[i % CHART_PALETTE.length], weight: weights.at(-1) ?? 0 }))
              .filter(({ weight }) => weight !== 0)
              .sort((a, b) => b.weight - a.weight);
            return (
              <div className="space-y-2">
                <OverAssignedNotice names={overAssigned ?? []} className="mx-2.5 md:mx-0" />
                <ul className="flex flex-wrap gap-x-3 gap-y-1 px-2.5 text-xs text-fg-muted md:px-1">
                  {latest.slice(0, NAMED).map(({ id, name, color, weight }) => (
                    <li key={id} className="flex min-w-0 max-w-full items-center gap-1.5">
                      <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: color }} aria-hidden="true" />
                      <span className="max-w-40 truncate">{name}</span>
                      <span className="tabular-nums text-fg">{formatPercent(weight, locale, { isRatio: true, fractionDigits: 1 })}</span>
                    </li>
                  ))}
                  {latest.length > NAMED && <li>{t('dashboards.moreCategories', { count: latest.length - NAMED })}</li>}
                </ul>
                <TaxonomyHistoryChart
                  dates={dates}
                  categories={categories}
                  currency={currency}
                  unit={selectValue({ options: OPTIONS }, options, 'unit') as HistoryUnit}
                  ariaLabel={header.title}
                  className="h-[230px] sm:h-[260px]"
                />
              </div>
            );
          }}
        </QueryState>
      </CardContent>
    </TaxonomyTile>
  );
}

export const allocationHistoryWidget: WidgetDefinition = {
  icon: ChartArea,
  group: 'holdings',
  widths: [6, 8, 12],
  defaultWidth: 12,
  options: OPTIONS,
  placeholderClassName: 'min-h-[340px]',
  useMoreTo: (options) => useTaxonomyLink('/taxonomies?view=history', options),
  useReport,
  Content: AllocationHistoryContent,
};
