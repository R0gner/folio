import { Scale } from 'lucide-react';
import { NoTargets, TargetTree } from '@/components/domain/RebalancingView';
import { ListSkeleton, QueryState } from '@/components/ui/QueryState';
import { useRebalancingQuery } from '@/hooks/useQueries';
import { hasTargetWeights } from '@/lib/rebalancing';
import { TaxonomyTile } from './TaxonomyTile';
import { reportOf, TAXONOMY_OPTION, useTaxonomyLink, useTileTaxonomy } from './useTileTaxonomy';
import type { WidgetContentProps, WidgetDefinition, WidgetOptions } from './widget';

function useReport(options: WidgetOptions) {
  const taxonomy = useTileTaxonomy(options);
  return reportOf(taxonomy, useRebalancingQuery(taxonomy.id));
}

function RebalancingContent({ options, ...header }: WidgetContentProps) {
  const taxonomy = useTileTaxonomy(options);
  const query = useRebalancingQuery(taxonomy.id);
  return (
    <TaxonomyTile taxonomy={taxonomy} {...header}>
      <QueryState query={query} loading={<ListSkeleton rows={4} className="px-3.5 pb-3.5 md:px-5" />}>
        {(report) =>
          hasTargetWeights(report) ? (
            <TargetTree key={report.taxonomyId} report={report} />
          ) : (
            <NoTargets taxonomyId={report.taxonomyId} />
          )
        }
      </QueryState>
    </TaxonomyTile>
  );
}

export const rebalancingWidget: WidgetDefinition = {
  icon: Scale,
  group: 'holdings',
  widths: [6, 8, 12],
  defaultWidth: 6,
  options: [TAXONOMY_OPTION],
  placeholderClassName: 'min-h-[300px]',
  useMoreTo: (options) => useTaxonomyLink('/taxonomies?tab=rebalancing', options),
  unscoped: 'period',
  useReport,
  Content: RebalancingContent,
};
