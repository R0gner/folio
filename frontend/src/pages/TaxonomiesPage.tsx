import { useCallback, useMemo, useRef, useState } from 'react';
import { ListTree, PieChart, Scale } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { TaxonomyHistoryChart, type HistoryUnit } from '@/components/charts/TaxonomyHistoryChart';
import { TreemapChart } from '@/components/charts/TreemapChart';
import { DrilldownDonut } from '@/components/domain/DrilldownDonut';
import { OverAssignedNotice } from '@/components/domain/OverAssignedNotice';
import { RebalancingView } from '@/components/domain/RebalancingView';
import { TaxonomyTree } from '@/components/domain/TaxonomyTree';
import { TimeframeBar } from '@/components/domain/TimeframeBar';
import { Page, PageSection } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/Button';
import { BottomSheet } from '@/components/ui/Dialog';
import { CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { PageTabs, TabPanel } from '@/components/ui/PageTabs';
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
import { useLinkParams } from '@/hooks/useLinkParams';
import { usePageActions } from '@/hooks/usePageActions';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useCanWrite, useTaxonomiesQuery, useTaxonomyHistoryQuery } from '@/hooks/useQueries';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { useFillViewport } from '@/hooks/useFillViewport';
import { FROM_TABLET } from '@/lib/breakpoints';
import { cn } from '@/lib/cn';
import { formatCurrency } from '@/lib/format';
import { newTaxonomyPath } from '@/lib/routes';

const VIEW_MODES = ['donut', 'history', 'treemap'] as const;
type ViewMode = (typeof VIEW_MODES)[number];

const TABS = ['allocation', 'rebalancing'] as const;
type TaxonomiesTab = (typeof TABS)[number];
/** What a link here hands over: the classification and the view. */
const LINK_PARAMS = ['taxonomy', 'view'];
const HISTORY_UNITS: readonly HistoryUnit[] = ['value', 'share'];

export function TaxonomiesPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const canWrite = useCanWrite();
  const { currency, locale, setSelectedTaxonomyId, resolveActiveTaxonomy } = usePortfolio();
  const [viewMode, setViewMode] = usePersistentState<ViewMode>('folio.taxonomies.view', 'donut', {
    isValid: isOneOf(VIEW_MODES),
  });

  const applyLink = useCallback(
    (params: URLSearchParams) => {
      const taxonomy = params.get('taxonomy');
      if (taxonomy) setSelectedTaxonomyId(taxonomy);
      const view = VIEW_MODES.find((mode) => mode === params.get('view'));
      if (view) setViewMode(view);
    },
    [setSelectedTaxonomyId, setViewMode],
  );
  useLinkParams(LINK_PARAMS, applyLink);

  const [historyUnit, setHistoryUnit] = usePersistentState<HistoryUnit>('folio.taxonomies.historyUnit', 'value', {
    storage: 'local',
    isValid: isOneOf(HISTORY_UNITS),
  });

  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab: TaxonomiesTab = searchParams.get('tab') === 'rebalancing' ? 'rebalancing' : 'allocation';
  const allocation = activeTab === 'allocation';
  const setTab = (next: TaxonomiesTab) =>
    setSearchParams(
      (prev) => {
        const params = new URLSearchParams(prev);
        if (next === 'allocation') params.delete('tab');
        else params.set('tab', next);
        return params;
      },
      { replace: true },
    );

  const taxonomiesQuery = useTaxonomiesQuery();
  const taxonomies = useMemo(() => taxonomiesQuery.data?.taxonomies ?? [], [taxonomiesQuery.data]);
  const activeCurrency = taxonomiesQuery.data?.currency ?? currency;
  const activeTaxonomy = useMemo(() => resolveActiveTaxonomy(taxonomies), [resolveActiveTaxonomy, taxonomies]);
  usePageActions(useEditActions({ kind: 'taxonomies', selected: activeTaxonomy?.id }));
  const historyQuery = useTaxonomyHistoryQuery(allocation && viewMode === 'history' ? activeTaxonomy?.id : null);
  const [showTree, setShowTree] = usePersistentState('folio.taxonomies.tree', false, { storage: 'local' });
  // Persistent slice labels need the width of a desktop card; phones keep the legend below the ring.
  const fromTablet = useMediaQuery(FROM_TABLET);
  const treePanel = fromTablet && showTree;
  const [treeSheetOpen, setTreeSheetOpen] = useState(false);
  // Phones: the donut view fills the screen and only its legend scrolls (no scroll inside a scrolling page).
  const fillRef = useRef<HTMLDivElement | null>(null);
  const fillHeight = useFillViewport(fillRef, allocation && !fromTablet && viewMode === 'donut' && Boolean(activeTaxonomy));

  return (
    <Page>
      <PageHeader
        title={t('taxonomies.title')}
        actions={
          activeTaxonomy && (
            <div className="flex flex-wrap sm:flex-nowrap items-center justify-between md:justify-end gap-2 w-full md:w-auto">
              <Select value={activeTaxonomy.id} onValueChange={setSelectedTaxonomyId}>
                <SelectTrigger
                  aria-label={t('taxonomies.selectTaxonomy')}
                  className="w-full sm:w-auto sm:min-w-[140px] sm:flex-1 md:flex-none"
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
              {allocation && (
                <>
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
                    variant={fromTablet && showTree ? 'secondary' : 'ghost'}
                    size="icon"
                    aria-pressed={fromTablet ? showTree : undefined}
                    aria-label={t('taxonomies.categories')}
                    title={t('taxonomies.categories')}
                    onClick={() => (fromTablet ? setShowTree(!showTree) : setTreeSheetOpen(true))}
                  >
                    <ListTree className="h-4 w-4" />
                  </Button>
                </>
              )}
            </div>
          )
        }
        tabs={
          activeTaxonomy && (
            <PageTabs
              value={activeTab}
              onValueChange={setTab}
              ariaLabel={t('taxonomies.tabsLabel')}
              tabs={[
                { value: 'allocation', label: t('taxonomies.tabAllocation'), icon: PieChart },
                { value: 'rebalancing', label: t('taxonomies.tabRebalancing'), icon: Scale },
              ]}
            />
          )
        }
      />

      <TabPanel index={TABS.indexOf(activeTab)}>
        <QueryState
          query={taxonomiesQuery}
          loading={<Skeleton className="h-[340px] w-full m-3.5 md:m-0" />}
          isEmpty={() => !activeTaxonomy}
          emptyTitle={t('taxonomies.empty')}
          emptyDescription={t('taxonomies.emptyHint')}
          emptyAction={
            canWrite && (
              <Button variant="secondary" size="sm" onClick={() => navigate(newTaxonomyPath())}>
                {t('data.taxonomies.new')}
              </Button>
            )
          }
        >
          {() =>
            activeTaxonomy &&
            (activeTab === 'rebalancing' ? (
              <RebalancingView taxonomyId={activeTaxonomy.id} />
            ) : (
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
                      legendClassName={fillHeight !== undefined ? 'flex-1 min-h-0' : 'max-h-[220px] lg:max-h-[264px]'}
                      legendColumns={2}
                      fill={fillHeight !== undefined}
                      shareAsOf={taxonomiesQuery.data?.asOf}
                    />
                  ) : (
                    <>
                      <CardHeader>
                        <div className="min-w-0 flex flex-wrap items-baseline gap-x-2">
                          <CardTitle>{activeTaxonomy.name}</CardTitle>
                          <span className="text-xs text-fg-muted tabular-nums">
                            {formatCurrency(activeTaxonomy.totalValue, activeCurrency, locale)}
                          </span>
                        </div>
                        {viewMode === 'history' && (
                          <SegmentedControl
                            size="sm"
                            value={historyUnit}
                            onValueChange={setHistoryUnit}
                            ariaLabel={t('taxonomies.historyUnit')}
                            options={HISTORY_UNITS.map((value) => ({ value, label: t(`taxonomies.unit.${value}`) }))}
                          />
                        )}
                      </CardHeader>
                      <CardContent className={viewMode === 'history' ? 'px-1 pb-2.5 md:px-4 md:pb-4' : undefined}>
                        <OverAssignedNotice names={activeTaxonomy.overAssigned} className={cn('mb-3', viewMode === 'history' && 'mx-2.5 md:mx-0')} />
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
                                  unit={historyUnit}
                                  ariaLabel={activeTaxonomy.name}
                                  className="h-[250px] sm:h-[300px]"
                                  fillViewport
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
                            fillViewport
                          />
                        )}
                      </CardContent>
                    </>
                  )}
                </PageSection>

              </SplitView>
            ))
          }
        </QueryState>
      </TabPanel>
      {activeTaxonomy && allocation && (
        <BottomSheet
          open={treeSheetOpen}
          onOpenChange={setTreeSheetOpen}
          title={t('taxonomies.categories')}
          tall
          onlyBelow="tablet"
        >
          <TaxonomyTree key={activeTaxonomy.id} taxonomy={activeTaxonomy} />
        </BottomSheet>
      )}
    </Page>
  );
}
