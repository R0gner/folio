import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { CHART_PALETTE } from '@/components/charts/chartTheme';
import { DonutChart } from '@/components/charts/DonutChart';
import { DrilldownDonut } from '@/components/domain/DrilldownDonut';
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

/** Card content: the active taxonomy as a drill-down donut; files without one show their positions. */
export function AllocationPanel() {
  const { t } = useTranslation();
  const { locale, dateRange, setSelectedTaxonomyId, resolveActiveTaxonomy } = usePortfolio();
  const { data: overview, isPending: overviewPending } = useOverviewQuery();
  // Valued at a past period's end, like the KPIs.
  const { data: taxonomyReport } = useTaxonomiesQuery(pastPeriodEnd(dateRange));

  const selectedTaxonomy = useMemo(
    () => resolveActiveTaxonomy(taxonomyReport?.taxonomies ?? []),
    [resolveActiveTaxonomy, taxonomyReport],
  );

  if (taxonomyReport && selectedTaxonomy) {
    return (
      <DrilldownDonut
        taxonomy={selectedTaxonomy}
        currency={taxonomyReport.currency}
        rootTitle={t('nav.taxonomies')}
        headerRight={
          taxonomyReport.taxonomies.length > 1 ? (
            <Select value={selectedTaxonomy.id} onValueChange={setSelectedTaxonomyId}>
              <SelectTrigger
                size="sm"
                aria-label={t('overview.allocationTaxonomy')}
                className="max-w-[150px]"
              >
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
    const { slices, taxonomyName } = overview.allocation;
    const title = taxonomyName || t('overview.allocationChart');
    return (
      <>
        <CardHeader>
          <CardTitle className="truncate">{title}</CardTitle>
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
            <ul className="space-y-1.5 max-h-[140px] overflow-y-auto pr-1">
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
      <CardHeader>
        <CardTitle>{t('nav.taxonomies')}</CardTitle>
      </CardHeader>
      <CardContent>
        {!overview && overviewPending && !taxonomyReport ? (
          <Skeleton className="h-[250px] w-full" />
        ) : (
          <EmptyState title={t('overview.noData')} />
        )}
      </CardContent>
    </>
  );
}
