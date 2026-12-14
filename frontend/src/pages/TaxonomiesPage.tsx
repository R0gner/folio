import { useMemo, useRef, useState } from 'react';
import { ListTree } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { TaxonomyHistoryChart } from '@/components/charts/TaxonomyHistoryChart';
import { TreemapChart } from '@/components/charts/TreemapChart';
import { DrilldownDonut } from '@/components/domain/DrilldownDonut';
import { TaxonomyTree } from '@/components/domain/TaxonomyTree';
import { TimeframeBar } from '@/components/domain/TimeframeBar';
import { Page, PageSection } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/Button';
import { BottomSheet } from '@/components/ui/Dialog';
import { CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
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
import { SplitView } from '@/components/ui/SplitView';
import { isOneOf, usePersistentState } from '@/hooks/usePersistentState';
import { useEditActions } from '@/hooks/useEditActions';
import { usePageActions } from '@/hooks/usePageActions';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useTaxonomiesQuery, useTaxonomyHistoryQuery } from '@/hooks/useQueries';
import { DESKTOP_QUERY, useMediaQuery } from '@/hooks/useMediaQuery';
import { useFillViewport } from '@/hooks/useFillViewport';
import { useScrollRestoration } from '@/hooks/useScrollRestoration';
import { cn } from '@/lib/cn';
import { formatCurrency } from '@/lib/format';

const VIEW_MODES = ['donut', 'history', 'treemap'] as const;
type ViewMode = (typeof VIEW_MODES)[number];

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
  usePageActions(useEditActions({ kind: 'taxonomies', selected: activeTaxonomy?.id }));
  const historyQuery = useTaxonomyHistoryQuery(viewMode === 'history' ? activeTaxonomy?.id : null);
  const [showTree, setShowTree] = usePersistentState('folio.taxonomies.tree', false, { storage: 'local' });
  // Persistent slice labels need the width of a desktop card; phones keep the legend below the ring.
  const isDesktop = useMediaQuery(DESKTOP_QUERY);
  const treePanel = isDesktop && showTree;
  // The open category tree takes 360px of that card, so labels then wait for a wider screen.
  const wide = useMediaQuery(treePanel ? '(min-width: 1280px)' : '(min-width: 1024px)');
  const [treeSheetOpen, setTreeSheetOpen] = useState(false);
  // Phones: the donut view fills the screen and only its legend scrolls (no scroll inside a scrolling page).
  const fillRef = useRef<HTMLDivElement | null>(null);
  const fillHeight = useFillViewport(fillRef, !isDesktop && viewMode === 'donut' && Boolean(activeTaxonomy));

  return (
    <Page>
      <PageHeader
        title={t('taxonomies.title')}
        actions={
          activeTaxonomy && (
            <div className="flex items-center justify-between md:justify-end gap-2 w-full md:w-auto">
              <Select value={activeTaxonomy.id} onValueChange={setSelectedTaxonomyId}>
                <SelectTrigger
                  aria-label={t('taxonomies.selectTaxonomy')}
                  className="min-w-0 md:min-w-[140px] flex-1 md:flex-none h-9"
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
              <Button
                variant={isDesktop && showTree ? 'secondary' : 'ghost'}
                size="icon"
                aria-pressed={isDesktop ? showTree : undefined}
                aria-label={t('taxonomies.categories')}
                title={t('taxonomies.categories')}
                onClick={() => (isDesktop ? setShowTree(!showTree) : setTreeSheetOpen(true))}
              >
                <ListTree className="h-4 w-4" />
              </Button>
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
            <SplitView
              ref={fillRef}
              style={{ height: fillHeight }}
              storageKey="folio.split.taxonomyTree"
              width={{ initial: 360, min: 260, max: 640 }}
              asideEnd
              asideClassName="lg:flex lg:flex-col"
              className={cn(
                'grid grid-cols-1 gap-0 md:gap-5',
                fillHeight !== undefined && 'grid-rows-[minmax(0,1fr)]',
              )}
              aside={
                treePanel && (
                  <PageSection title={t('taxonomies.categories')} className="lg:flex lg:flex-col lg:flex-1">
                    <div className="relative lg:flex-1">
                      <div className="max-h-[60vh] overflow-y-auto px-2 pb-3 lg:max-h-none lg:absolute lg:inset-0">
                        <TaxonomyTree key={activeTaxonomy.id} taxonomy={activeTaxonomy} />
                      </div>
                    </div>
                  </PageSection>
                )
              }
            >
              <PageSection className={cn('overflow-visible', fillHeight !== undefined && 'flex flex-col')}>
                {viewMode === 'donut' ? (
                  <DrilldownDonut
                    taxonomy={activeTaxonomy}
                    currency={activeCurrency}
                    rootTitle={activeTaxonomy.name}
                    chartClassName="h-[240px] sm:h-[280px] lg:h-[520px]"
                    labels={wide}
                    radius={wide ? ['46%', '72%'] : undefined}
                    legendClassName={fillHeight !== undefined ? 'flex-1 min-h-0' : 'max-h-[220px] lg:max-h-[264px]'}
                    legendColumns={2}
                    fill={fillHeight !== undefined}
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
                        // New chart per taxonomy: morphing one hierarchy into an unrelated one stacked both label sets.
                        <TreemapChart
                          key={activeTaxonomy.id}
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

            </SplitView>
          )
        }
      </QueryState>
      {activeTaxonomy && (
        <BottomSheet
          open={treeSheetOpen}
          onOpenChange={setTreeSheetOpen}
          title={t('taxonomies.categories')}
          tall
          phoneOnly
        >
          <TaxonomyTree key={activeTaxonomy.id} taxonomy={activeTaxonomy} />
        </BottomSheet>
      )}
    </Page>
  );
}
