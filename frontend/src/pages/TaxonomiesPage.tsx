import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { TaxonomyCategory } from '@/api/types';
import { CHART_PALETTE } from '@/components/charts/EChart';
import { TaxonomyHistoryChart } from '@/components/charts/TaxonomyHistoryChart';
import { TreemapChart } from '@/components/charts/TreemapChart';
import { DrilldownDonut } from '@/components/domain/DrilldownDonut';
import { EmptyState, ErrorBanner } from '@/components/domain/StateFeedback';
import { TimeframeBar } from '@/components/domain/TimeframeBar';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/Select';
import { Skeleton } from '@/components/ui/Skeleton';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useTaxonomiesQuery, useTaxonomyHistoryQuery } from '@/hooks/useQueries';
import { useScrollRestoration } from '@/hooks/useScrollRestoration';
import { formatCurrency, formatPercent } from '@/lib/format';

interface FlatCategoryRow {
  id: string;
  name: string;
  color: string | null;
  depth: number;
  actualValue: number;
  actualWeight: number;
  targetWeight: number | null;
}

function flattenCategories(categories: TaxonomyCategory[], depth = 0): FlatCategoryRow[] {
  const rows: FlatCategoryRow[] = [];
  for (const cat of categories) {
    rows.push({
      id: cat.id,
      name: cat.name,
      color: cat.color,
      depth,
      actualValue: cat.actualValue,
      actualWeight: cat.actualWeight,
      targetWeight: cat.targetWeight,
    });
    if (cat.children.length > 0) {
      rows.push(...flattenCategories(cat.children, depth + 1));
    }
  }
  return rows;
}

export function TaxonomiesPage() {
  const { t } = useTranslation();
  const { currency, locale, setSelectedTaxonomyId, resolveActiveTaxonomy } = usePortfolio();
  const [viewMode, setViewMode] = useState<'donut' | 'history' | 'treemap'>('donut');

  const taxonomiesQuery = useTaxonomiesQuery();
  useScrollRestoration(Boolean(taxonomiesQuery.data));
  const taxonomies = useMemo(
    () => taxonomiesQuery.data?.taxonomies ?? [],
    [taxonomiesQuery.data],
  );
  const activeCurrency = taxonomiesQuery.data?.currency ?? currency;

  const activeTaxonomy = useMemo(
    () => resolveActiveTaxonomy(taxonomies),
    [resolveActiveTaxonomy, taxonomies],
  );

  const historyQuery = useTaxonomyHistoryQuery(
    viewMode === 'history' ? activeTaxonomy?.id : null,
  );

  const flatRows = useMemo(
    () => (activeTaxonomy ? flattenCategories(activeTaxonomy.categories) : []),
    [activeTaxonomy],
  );

  if (taxonomiesQuery.isError) {
    return (
      <div className="p-3.5 md:p-0">
        <ErrorBanner
          message={taxonomiesQuery.error instanceof Error ? taxonomiesQuery.error.message : undefined}
          onRetry={() => void taxonomiesQuery.refetch()}
        />
      </div>
    );
  }

  return (
    <div className="space-y-0 md:space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 md:p-0 border-b border-border md:border-none bg-surface md:bg-transparent">
        <h1 className="hidden md:block text-xl font-semibold tracking-tight text-fg">
          {t('taxonomies.title')}
        </h1>

        {taxonomies.length > 0 && activeTaxonomy && (
          <div className="flex items-center justify-between md:justify-end gap-2 w-full md:w-auto flex-wrap">
            <Select value={activeTaxonomy.id} onValueChange={setSelectedTaxonomyId}>
              <SelectTrigger
                aria-label={t('taxonomies.selectTaxonomy')}
                className="min-w-[140px] flex-1 md:flex-none h-9"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {taxonomies.map((tax) => (
                  <SelectItem key={tax.id} value={tax.id}>
                    {tax.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <div
              role="group"
              aria-label="Chart type"
              className="inline-flex rounded-lg border border-border bg-bg p-0.5 shrink-0"
            >
              <button
                type="button"
                onClick={() => setViewMode('donut')}
                aria-pressed={viewMode === 'donut'}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  viewMode === 'donut'
                    ? 'bg-surface text-fg shadow-xs'
                    : 'text-fg-muted hover:text-fg'
                }`}
              >
                {t('taxonomies.donutView')}
              </button>
              <button
                type="button"
                onClick={() => setViewMode('history')}
                aria-pressed={viewMode === 'history'}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  viewMode === 'history'
                    ? 'bg-surface text-fg shadow-xs'
                    : 'text-fg-muted hover:text-fg'
                }`}
              >
                {t('taxonomies.historyView')}
              </button>
              <button
                type="button"
                onClick={() => setViewMode('treemap')}
                aria-pressed={viewMode === 'treemap'}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  viewMode === 'treemap'
                    ? 'bg-surface text-fg shadow-xs'
                    : 'text-fg-muted hover:text-fg'
                }`}
              >
                {t('taxonomies.treemapView')}
              </button>
            </div>
          </div>
        )}
      </div>

      {!taxonomiesQuery.data && taxonomiesQuery.isPending ? (
        <div className="p-3.5 md:p-0">
          <Skeleton className="h-[340px] w-full" />
        </div>
      ) : !activeTaxonomy ? (
        <Card bleed className="border-t-0 md:border-t">
          <EmptyState title={t('taxonomies.empty')} />
        </Card>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-0 md:gap-5">
          {/* Interactive Chart (Unified Single-Row Drill-Down Donut / Stacked Area / Treemap) */}
          <Card bleed className="border-t-0 md:border-t">
            {viewMode === 'donut' ? (
              <DrilldownDonut
                taxonomy={activeTaxonomy}
                currency={activeCurrency}
                rootTitle={activeTaxonomy.name}
                chartClassName="h-[240px] sm:h-[280px]"
                maxLegendItems={12}
              />
            ) : (
              <>
                <CardHeader>
                  <CardTitle>{activeTaxonomy.name}</CardTitle>
                  <span className="text-xs text-fg-muted tabular-nums">
                    {formatCurrency(activeTaxonomy.totalValue, activeCurrency, locale)}
                  </span>
                </CardHeader>
                <CardContent
                  className={viewMode === 'history' ? 'px-1 pb-2.5 md:px-4 md:pb-4' : undefined}
                >
                  {viewMode === 'history' ? (
                    !historyQuery.data && historyQuery.isPending ? (
                      <Skeleton className="h-[280px] w-full" />
                    ) : historyQuery.isError ? (
                      <ErrorBanner
                        message={
                          historyQuery.error instanceof Error
                            ? historyQuery.error.message
                            : undefined
                        }
                        onRetry={() => void historyQuery.refetch()}
                      />
                    ) : historyQuery.data && historyQuery.data.dates.length > 0 ? (
                      <div
                        className={`space-y-2 transition-opacity duration-150 ${
                          historyQuery.isPlaceholderData ? 'opacity-80' : 'opacity-100'
                        }`}
                      >
                        <TaxonomyHistoryChart
                          dates={historyQuery.data.dates}
                          categories={historyQuery.data.categories}
                          currency={historyQuery.data.currency}
                          ariaLabel={activeTaxonomy.name}
                          className="h-[250px] sm:h-[300px]"
                        />
                        <div className="px-1.5 pt-2 border-t border-border/60 flex justify-center md:justify-start">
                          <TimeframeBar className="w-full md:w-auto" />
                        </div>
                      </div>
                    ) : (
                      <EmptyState title={t('overview.noData')} />
                    )
                  ) : (
                    <TreemapChart
                      categories={activeTaxonomy.categories}
                      currency={activeCurrency}
                      ariaLabel={activeTaxonomy.name}
                      className="h-[260px] sm:h-[320px]"
                    />
                  )}
                </CardContent>
              </>
            )}
          </Card>

          {/* Breakdown Table */}
          <Card bleed className="border-t-0 md:border-t">
            <CardHeader>
              <CardTitle>{t('taxonomies.category')}</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="overflow-x-auto">
                <table className="w-full text-sm border-collapse">
                  <thead>
                    <tr className="border-b border-border text-xs text-fg-muted">
                      <th scope="col" className="py-2 pr-2 text-left font-medium">
                        {t('taxonomies.category')}
                      </th>
                      <th scope="col" className="py-2 px-2 text-right font-medium">
                        {t('taxonomies.value')}
                      </th>
                      <th scope="col" className="py-2 px-2 text-right font-medium">
                        {t('taxonomies.actualWeight')}
                      </th>
                      <th scope="col" className="py-2 pl-2 text-right font-medium">
                        {t('taxonomies.targetWeight')}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {flatRows.map((row, idx) => (
                      <tr key={row.id} className="hover:bg-surface-hover transition-colors">
                        <td className="py-2.5 pr-2">
                          <div
                            className="flex items-center gap-2 min-w-0"
                            style={{ paddingLeft: `${row.depth * 12}px` }}
                          >
                            <span
                              className="h-2.5 w-2.5 rounded-full shrink-0"
                              style={{
                                backgroundColor:
                                  row.color || CHART_PALETTE[idx % CHART_PALETTE.length],
                              }}
                            />
                            <span
                              className={`truncate ${
                                row.depth === 0 ? 'font-medium text-fg' : 'text-fg-muted'
                              }`}
                            >
                              {row.name}
                            </span>
                          </div>
                        </td>
                        <td className="py-2.5 px-2 text-right tabular-nums text-fg whitespace-nowrap">
                          {formatCurrency(row.actualValue, activeCurrency, locale)}
                        </td>
                        <td className="py-2.5 px-2 text-right tabular-nums font-medium text-fg whitespace-nowrap">
                          {formatPercent(row.actualWeight, locale, {
                            isRatio: true,
                            fractionDigits: 1,
                          })}
                        </td>
                        <td className="py-2.5 pl-2 text-right tabular-nums text-fg-muted whitespace-nowrap">
                          {row.targetWeight !== null
                            ? formatPercent(row.targetWeight, locale, {
                                isRatio: true,
                                fractionDigits: 1,
                              })
                            : '—'}
                        </td>
                      </tr>
                    ))}
                    {activeTaxonomy.unassignedValue > 0 && (
                      <tr className="text-fg-muted">
                        <td className="py-2.5 pr-2">{t('taxonomies.unassigned')}</td>
                        <td className="py-2.5 px-2 text-right tabular-nums">
                          {formatCurrency(activeTaxonomy.unassignedValue, activeCurrency, locale)}
                        </td>
                        <td className="py-2.5 px-2 text-right">—</td>
                        <td className="py-2.5 pl-2 text-right">—</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
