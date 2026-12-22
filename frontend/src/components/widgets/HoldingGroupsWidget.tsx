import { Layers } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { OverAssignedNotice } from '@/components/domain/OverAssignedNotice';
import { NoHoldings } from '@/components/domain/ShowMax';
import { ChangeBadge, CompactRow } from '@/components/domain/SecurityRows';
import { ListSkeleton, QueryState } from '@/components/ui/QueryState';
import { pastPeriodEnd, usePortfolio } from '@/hooks/usePortfolioContext';
import { useHoldingsQuery } from '@/hooks/useQueries';
import { formatCurrency, formatPercent } from '@/lib/format';
import { TaxonomyTile } from './TaxonomyTile';
import { reportOf, TAXONOMY_OPTION, useTaxonomyLink, useTileTaxonomy } from './useTileTaxonomy';
import type { WidgetContentProps, WidgetDefinition } from './widget';

function useGroupedHoldings(taxonomyId: string | undefined) {
  return useHoldingsQuery({ to: pastPeriodEnd(usePortfolio().dateRange), groupBy: taxonomyId, ready: Boolean(taxonomyId) });
}

function HoldingGroupsContent({ options, ...header }: WidgetContentProps) {
  const { t } = useTranslation();
  const { locale } = usePortfolio();
  const taxonomy = useTileTaxonomy(options);
  const query = useGroupedHoldings(taxonomy.id);
  return (
    <TaxonomyTile taxonomy={taxonomy} {...header}>
      <QueryState
        query={query}
        loading={<ListSkeleton rows={4} className="px-3.5 pb-3.5 md:px-5" />}
      >
        {({ grouping, currency }) =>
          grouping?.groups.length ? (
            <>
              <OverAssignedNotice names={grouping.overAssigned} className="mx-3.5 mb-2 md:mx-5" />
              <div className="divide-y divide-border pb-1 md:px-5 md:pb-3">
                {grouping.groups.map((group) => (
                  <CompactRow
                    key={group.id}
                    color={group.color}
                    name={group.name}
                    detail={[
                      formatPercent(group.weight, locale, { isRatio: true, fractionDigits: 1 }),
                      t('holdings.count', { count: group.holdings.length + group.cashAccounts.length }),
                    ].join(' · ')}
                    value={formatCurrency(group.value, currency, locale)}
                  >
                    <ChangeBadge change={group.unrealizedGainPct} />
                  </CompactRow>
                ))}
              </div>
            </>
          ) : (
            <NoHoldings />
          )
        }
      </QueryState>
    </TaxonomyTile>
  );
}

export const holdingGroupsWidget: WidgetDefinition = {
  icon: Layers,
  group: 'holdings',
  widths: [4, 6, 8, 12],
  defaultWidth: 6,
  options: [TAXONOMY_OPTION],
  placeholderClassName: 'min-h-[300px]',
  useMoreTo: (options) => useTaxonomyLink('/holdings', options),
  unscoped: 'day',
  useReport: (options) => {
    const taxonomy = useTileTaxonomy(options);
    return reportOf(taxonomy, useGroupedHoldings(taxonomy.id));
  },
  Content: HoldingGroupsContent,
};
