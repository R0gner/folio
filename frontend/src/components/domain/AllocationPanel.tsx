import { useMemo, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { CHART_PALETTE } from '@/components/charts/chartTheme';
import { DonutChart } from '@/components/charts/DonutChart';
import { DrilldownDonut } from '@/components/domain/DrilldownDonut';
import { NoHoldings } from '@/components/domain/ShowMax';
import { CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/QueryState';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/Select';
import { Skeleton } from '@/components/ui/Skeleton';
import { pastPeriodEnd, usePortfolio } from '@/hooks/usePortfolioContext';
import { useOverviewQuery, useTaxonomiesQuery } from '@/hooks/useQueries';
import { formatCurrency, formatPercent } from '@/lib/format';

interface AllocationPanelProps {
  /** As a dashboard tile: its own title and header controls instead of the taxonomy switch. */
  tile?: { id: string; title?: string; taxonomyId?: string; aside: ReactNode };
}

/** Same height as the header of the other tiles. */
const TILE_HEADER = 'h-12 flex-nowrap py-0 md:py-0';

/** Card content: the active taxonomy as a drill-down donut; files without one show their positions. */
export function AllocationPanel({ tile }: AllocationPanelProps) {
  const { t } = useTranslation();
  const { locale, dateRange, setSelectedTaxonomyId, resolveActiveTaxonomy } = usePortfolio();
  const { data: overview, isPending: overviewPending } = useOverviewQuery();
  // Valued at a past period's end, like the KPIs.
  const { data: taxonomyReport } = useTaxonomiesQuery(pastPeriodEnd(dateRange));

  const tileTaxonomyId = tile?.taxonomyId;
  const selectedTaxonomy = useMemo(() => {
    const taxonomies = taxonomyReport?.taxonomies ?? [];
    return taxonomies.find((tax) => tax.id === tileTaxonomyId) ?? resolveActiveTaxonomy(taxonomies);
  }, [resolveActiveTaxonomy, taxonomyReport, tileTaxonomyId]);

  if (taxonomyReport && selectedTaxonomy) {
    return (
      <DrilldownDonut
        taxonomy={selectedTaxonomy}
        currency={taxonomyReport.currency}
        rootTitle={tile ? (tile.title ?? selectedTaxonomy.name) : t('nav.taxonomies')}
        storageScope={tile?.id}
        headerRight={
          tile ? (
            tile.aside
          ) : taxonomyReport.taxonomies.length > 1 ? (
            <Select value={selectedTaxonomy.id} onValueChange={setSelectedTaxonomyId}>
              <SelectTrigger size="sm" aria-label={t('overview.allocationTaxonomy')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {taxonomyReport.taxonomies.map((tax) => (
                  <SelectItem key={tax.id} value={tax.id}>
                    {tax.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : undefined
        }
        chartClassName="h-[200px]"
      />
    );
  }

  if (overview && overview.allocation.slices.length > 0) {
    const { slices, taxonomyId, taxonomyName } = overview.allocation;
    const title = tile?.title ?? (taxonomyId ? taxonomyName : t('nav.holdings'));
    return (
      <>
        <CardHeader className={tile && TILE_HEADER}>
          <CardTitle className="truncate">{title}</CardTitle>
          {tile?.aside}
        </CardHeader>
        <CardContent>
          <div className="space-y-3">
            <DonutChart
              slices={slices}
              currency={overview.currency}
              ariaLabel={title}
              className="h-[200px]"
              centerValue={formatCurrency(overview.kpis.totalValue, overview.currency, locale)}
              centerLabel={t('common.total')}
            />
            {/* Focusable, as it scrolls and has nothing to tab to inside. */}
            <ul
              tabIndex={0}
              aria-label={title}
              className="space-y-1.5 max-h-[140px] overflow-y-auto rounded-md pr-1 focus:outline-none focus-visible:ring-1 focus-visible:ring-accent"
            >
              {slices.map((slice, idx) => (
                <li key={slice.id} className="flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="h-2.5 w-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: slice.color || CHART_PALETTE[idx % CHART_PALETTE.length] }}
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
        </CardContent>
      </>
    );
  }

  return (
    <>
      <CardHeader className={tile && TILE_HEADER}>
        <CardTitle>{tile?.title ?? t('nav.taxonomies')}</CardTitle>
        {tile?.aside}
      </CardHeader>
      <CardContent>
        {!overview && overviewPending && !taxonomyReport ? (
          <Skeleton className="h-[250px] w-full" />
        ) : pastPeriodEnd(dateRange) ? (
          <NoHoldings />
        ) : (
          <EmptyState title={t('overview.noData')} />
        )}
      </CardContent>
    </>
  );
}
