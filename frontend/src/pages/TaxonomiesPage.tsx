import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { TaxonomyCategory } from '@/api/types';
import { CHART_PALETTE } from '@/components/charts/chartTheme';
import { TaxonomyHistoryChart } from '@/components/charts/TaxonomyHistoryChart';
import { TreemapChart } from '@/components/charts/TreemapChart';
import { DrilldownDonut } from '@/components/domain/DrilldownDonut';
import { TimeframeBar } from '@/components/domain/TimeframeBar';
import { Page, PageSection } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import type { DataTableColumn } from '@/components/ui/DataTable';
import { PagedList } from '@/components/ui/PagedList';
import { QueryState } from '@/components/ui/QueryState';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/Select';
import { Skeleton } from '@/components/ui/Skeleton';
import { isOneOf, usePersistentState } from '@/hooks/usePersistentState';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useTaxonomiesQuery, useTaxonomyHistoryQuery } from '@/hooks/useQueries';
import { useScrollRestoration } from '@/hooks/useScrollRestoration';
import { formatCurrency, formatPercent } from '@/lib/format';

const VIEW_MODES = ['donut', 'history', 'treemap'] as const;
type ViewMode = (typeof VIEW_MODES)[number];

interface CategoryRow {
  id: string;
  name: string;
  color: string | null;
  depth: number;
  value: number;
  weight: number | null;
  targetWeight: number | null;
  /** The "unassigned" remainder row below the categories. */
  unassigned?: boolean;
}

function flattenCategories(categories: TaxonomyCategory[], depth = 0, rows: CategoryRow[] = []): CategoryRow[] {
  for (const cat of categories) {
    rows.push({
      id: cat.id,
      name: cat.name,
      color: cat.color ?? CHART_PALETTE[rows.length % CHART_PALETTE.length],
      depth,
      value: cat.actualValue,
      weight: cat.actualWeight,
      targetWeight: cat.targetWeight,
    });
    flattenCategories(cat.children, depth + 1, rows);
  }
  return rows;
}

export function TaxonomiesPage() {
  const { t } = useTranslation();
  const { currency, locale, setSelectedTaxonomyId, resolveActiveTaxonomy } = usePortfolio();
  const [viewMode, setViewMode] = usePersistentState<ViewMode>('folio.taxonomies.view', 'donut', {
    isValid: isOneOf(VIEW_MODES),
  });

  const taxonomiesQuery = useTaxonomiesQuery();
  useScrollRestoration(Boolean(taxonomiesQuery.data));
  const taxonomies = useMemo(() => taxonomiesQuery.data?.taxonomies ?? [], [taxonomiesQuery.data]);
  const activeCurrency = taxonomiesQuery.data?.currency ?? currency;
  const activeTaxonomy = useMemo(() => resolveActiveTaxonomy(taxonomies), [resolveActiveTaxonomy, taxonomies]);
  const historyQuery = useTaxonomyHistoryQuery(viewMode === 'history' ? activeTaxonomy?.id : null);

  const rows = useMemo<CategoryRow[]>(() => {
    if (!activeTaxonomy) return [];
    const flat = flattenCategories(activeTaxonomy.categories);
    if (activeTaxonomy.unassignedValue > 0) {
      flat.push({
        id: '__unassigned__',
        name: t('taxonomies.unassigned'),
        color: null,
        depth: 0,
        value: activeTaxonomy.unassignedValue,
        weight: null,
        targetWeight: null,
        unassigned: true,
      });
    }
    return flat;
  }, [activeTaxonomy, t]);

  const columns = useMemo<DataTableColumn<CategoryRow>[]>(
    () => [
      {
        id: 'name',
        header: t('taxonomies.category'),
        cell: (row) => (
          <div className="flex items-center gap-2 min-w-0" style={{ paddingLeft: `${row.depth * 12}px` }}>
            {row.color && <span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ backgroundColor: row.color }} />}
            <span className={`truncate ${row.depth === 0 && !row.unassigned ? 'font-medium text-fg' : 'text-fg-muted'}`}>
              {row.name}
            </span>
          </div>
        ),
      },
      {
        id: 'value',
        header: t('taxonomies.value'),
        align: 'right',
        cellClassName: 'tabular-nums text-fg whitespace-nowrap',
        cell: (row) => formatCurrency(row.value, activeCurrency, locale),
      },
      {
        id: 'weight',
        header: t('taxonomies.actualWeight'),
        align: 'right',
        cellClassName: 'tabular-nums font-medium text-fg whitespace-nowrap',
        cell: (row) =>
          row.weight === null ? '—' : formatPercent(row.weight, locale, { isRatio: true, fractionDigits: 1 }),
      },
      {
        id: 'target',
        header: t('taxonomies.targetWeight'),
        align: 'right',
        cellClassName: 'tabular-nums text-fg-muted whitespace-nowrap',
        cell: (row) =>
          row.targetWeight === null
            ? '—'
            : formatPercent(row.targetWeight, locale, { isRatio: true, fractionDigits: 1 }),
      },
    ],
    [t, locale, activeCurrency],
  );

  return (
    <Page>
      <PageHeader
        title={t('taxonomies.title')}
        actions={
          activeTaxonomy && (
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
              <SegmentedControl
                value={viewMode}
                onValueChange={setViewMode}
                ariaLabel={t('taxonomies.chartType')}
                options={[
                  { value: 'donut', label: t('taxonomies.donutView') },
                  { value: 'history', label: t('taxonomies.historyView') },
                  { value: 'treemap', label: t('taxonomies.treemapView') },
                ]}
              />
            </div>
          )
        }
      />

      <QueryState
        query={taxonomiesQuery}
        loading={<Skeleton className="h-[340px] w-full m-3.5 md:m-0" />}
        isEmpty={() => !activeTaxonomy}
        emptyTitle={t('taxonomies.empty')}
      >
        {() =>
          activeTaxonomy && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-0 md:gap-5">
              <PageSection className="overflow-visible">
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
                    <CardContent className={viewMode === 'history' ? 'px-1 pb-2.5 md:px-4 md:pb-4' : undefined}>
                      {viewMode === 'history' ? (
                        <QueryState
                          query={historyQuery}
                          loading={<Skeleton className="h-[280px] w-full" />}
                          isEmpty={(h) => h.dates.length === 0}
                          emptyTitle={t('overview.noData')}
                          errorClassName=""
                        >
                          {(history) => (
                            <div
                              className={`space-y-2 transition-opacity duration-150 ${
                                historyQuery.isPlaceholderData ? 'opacity-80' : 'opacity-100'
                              }`}
                            >
                              <TaxonomyHistoryChart
                                dates={history.dates}
                                categories={history.categories}
                                currency={history.currency}
                                ariaLabel={activeTaxonomy.name}
                                className="h-[250px] sm:h-[300px]"
                              />
                              <div className="px-1.5 pt-2 border-t border-border/60 flex justify-center md:justify-start">
                                <TimeframeBar className="w-full md:w-auto" />
                              </div>
                            </div>
                          )}
                        </QueryState>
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
              </PageSection>

              <PageSection title={t('taxonomies.category')}>
                <PagedList rows={rows} columns={columns} getRowKey={(row) => row.id} rowType="display" compact borderedTop />
              </PageSection>
            </div>
          )
        }
      </QueryState>
    </Page>
  );
}
