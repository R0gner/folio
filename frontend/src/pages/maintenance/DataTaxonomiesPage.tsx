import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowUpDown, Check, Copy, Landmark, Layers, Plus, Trash2, Upload, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { Change, StructureAssignment, StructureCategory, StructureTaxonomy } from '@/api/types';
import { MaskRow } from '@/components/maintenance/MaskList';
import { EditorPane, FieldRow, MaskLayout, NoteField } from '@/components/maintenance/MaskLayout';
import { AssignVehiclesSheet, QuickAssignUnassignedSheet } from '@/components/maintenance/TaxonomyAssignSheets';
import { CategoryOrderSheet, TaxonomyOrderSheet } from '@/components/maintenance/TaxonomyOrderSheets';
import { TaxonomyTree } from '@/components/maintenance/TaxonomyTree';
import { Page, PageSection } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { ColorPicker } from '@/components/ui/ColorPicker';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { FabSpacer, PrimaryAction } from '@/components/ui/Fab';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Notice } from '@/components/ui/Notice';
import { PagedList } from '@/components/ui/PagedList';
import { ListSkeleton, MutationError, QueryState } from '@/components/ui/QueryState';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/Select';
import { Snackbar } from '@/components/ui/Snackbar';
import { Switch } from '@/components/ui/Switch';
import { useBack } from '@/hooks/useAppNavigation';
import { useDraft } from '@/hooks/useDraft';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { usePageActions } from '@/hooks/usePageActions';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useTaxonomyExportAction } from '@/hooks/useTaxonomyExportAction';
import {
  useAccountsQuery,
  useDataChangesMutation,
  useInstrumentsQuery,
  useSendChangesOnUnload,
  useTaxonomyStructureQuery,
  useWriteLockReason,
} from '@/hooks/useQueries';
import { FROM_DESKTOP } from '@/lib/breakpoints';
import { cn } from '@/lib/cn';
import { COLOR_PALETTE, contrastInkFor, normalizeHex } from '@/lib/color';
import { freeName } from '@/lib/dashboards';
import type { PageAction } from '@/lib/pageActions';
import { dataTaxonomyPath, newTaxonomyPath, TAXONOMY_IMPORT_PATH } from '@/lib/routes';
import { MAX_TAXONOMY_NAME } from '@/lib/taxonomyImport';
import {
  buildSetCategoryAssignmentChange,
  buildVehicleAssignmentsMap,
  descendantIdsOf,
  fillRemainingWeight,
  flattenCategories,
  freeWeight,
  fromPercent,
  parsePercentInput,
  siblingWeightSummary,
  toPercent,
  TOP_LEVEL,
  unassignedVehicles,
  vehicleOtherAssignedWeight,
  weightOnParentChange,
  type FlatCategory,
  type VehicleRef,
} from '@/lib/taxonomyForm';

const NEW = 'new';
const TOP = TOP_LEVEL;
/** PP's taxonomy templates (TaxonomyOps), in PP's menu order. */
const TEMPLATES = [
  'assetclasses',
  'regions',
  'regions-msci',
  'industry-gics',
  'industry-gics-1st-level',
  'industry-simple',
  'kommer',
  'security-type',
] as const;
const EMPTY = '__empty';
const COPY = 'copy:';
/** Legacy `?category=__taxonomy` deep link: redirects cleanly into inline title edit mode. */
const TAXONOMY_LEGACY = '__taxonomy';

/** 6 high-contrast quick-pick swatches from Folio's curated 16-colour palette for 1-click recolouring. */
const QUICK_SWATCH_KEYS = ['indigo', 'emerald', 'sky', 'amber', 'rose', 'violet'] as const;
const QUICK_SWATCHES = QUICK_SWATCH_KEYS.map((key) => COLOR_PALETTE.find((c) => c.key === key)!);

/**
 * Classifications management:
 * - `/data/taxonomies`: overview list of all classifications (name, category count, assigned items, quick delete)
 *   with PrimaryAction / FAB to create a new classification.
 * - `/data/taxonomies/new`: create an empty classification or from a PP template.
 * - `/data/taxonomies/:id`: Concept A direct-tree editor & sticky category inspector with inline `EditableTitle`,
 *   direct visible Delete classification button + `+ New category` PrimaryAction, drag-and-drop tree, and
 *   calm handling of PP's default unconfigured 100 % weights.
 */
export function DataTaxonomiesPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const back = useBack();
  const { target } = useParams<{ target?: string }>();
  const [params] = useSearchParams();
  const rawCategory = params.get('category') ?? undefined;
  const category = rawCategory === TAXONOMY_LEGACY ? undefined : rawCategory;
  const parent = params.get('parent') ?? undefined;
  const isSplit = useMediaQuery(FROM_DESKTOP);

  const structure = useTaxonomyStructureQuery();
  const instrumentsQuery = useInstrumentsQuery(Boolean(target && target !== NEW));
  const accountsQuery = useAccountsQuery();
  const writeLock = useWriteLockReason();

  const vehicles = useMemo<VehicleRef[]>(() => {
    const list: VehicleRef[] = [];
    for (const i of instrumentsQuery.data?.instruments ?? []) {
      list.push({
        uuid: i.uuid,
        name: i.name,
        kind: 'SECURITY',
        sublabel: [i.ticker, i.isin, i.currency].filter(Boolean).join(' · ') || undefined,
        retired: i.retired,
      });
    }
    for (const a of accountsQuery.data?.accounts ?? []) {
      list.push({
        uuid: a.uuid,
        name: a.name,
        kind: 'ACCOUNT',
        sublabel: a.currency,
        retired: a.retired,
      });
    }
    return list;
  }, [instrumentsQuery.data, accountsQuery.data]);

  const [editingTitle, setEditingTitle] = useState(false);
  const [deleteTaxOpen, setDeleteTaxOpen] = useState(false);
  const [quickAssignOpen, setQuickAssignOpen] = useState(false);
  const [orderOpen, setOrderOpen] = useState(false);
  const [confirmTreeDelete, setConfirmTreeDelete] = useState<FlatCategory | null>(null);
  const [pendingUndoDelete, setPendingUndoDelete] = useState<{ taxonomyId: string; id: string; name: string } | null>(
    null,
  );

  const renameMutation = useDataChangesMutation();
  const moveMutation = useDataChangesMutation();
  const deleteMutation = useDataChangesMutation();
  const sendOnUnload = useSendChangesOnUnload();

  // Keep a ref to any pending undo-delete so navigating Back, switching taxonomies, unmounting, or reloading flushes it.
  const pendingUndoRef = useRef<{ taxonomyId: string; id: string } | null>(null);

  const deleteMutate = deleteMutation.mutate;
  const flushPendingViaMutation = useCallback(() => {
    const pending = pendingUndoRef.current;
    if (!pending) return;
    pendingUndoRef.current = null;
    setPendingUndoDelete(null);
    deleteMutate([{ op: 'category.delete', input: { taxonomyId: pending.taxonomyId, id: pending.id } }]);
  }, [deleteMutate]);

  useEffect(() => {
    setEditingTitle(false);
  }, [target]);

  useEffect(() => {
    // Navigating Back to /data/taxonomies or switching taxonomy keeps DataTaxonomiesPage mounted: flush pending delete now.
    if (pendingUndoRef.current && pendingUndoRef.current.taxonomyId !== target) {
      flushPendingViaMutation();
    }
  }, [target, flushPendingViaMutation]);

  useEffect(() => {
    const flushUnload = () => {
      const pending = pendingUndoRef.current;
      if (!pending) return;
      pendingUndoRef.current = null;
      sendOnUnload([{ op: 'category.delete', input: { taxonomyId: pending.taxonomyId, id: pending.id } }]);
    };
    window.addEventListener('beforeunload', flushUnload);
    window.addEventListener('pagehide', flushUnload);
    return () => {
      window.removeEventListener('beforeunload', flushUnload);
      window.removeEventListener('pagehide', flushUnload);
      flushUnload();
    };
  }, [sendOnUnload]);

  // Gracefully handle legacy `?category=__taxonomy` deep links by entering inline title edit mode.
  useEffect(() => {
    if (rawCategory === TAXONOMY_LEGACY && target && target !== NEW) {
      if (!writeLock) setEditingTitle(true);
      navigate(dataTaxonomyPath(target), { replace: true });
    }
  }, [rawCategory, target, writeLock, navigate]);

  const taxonomyCount = structure.data?.taxonomies.length ?? 0;
  const exportAction = useTaxonomyExportAction(target);
  const pageActions = useMemo<PageAction[]>(() => {
    if (target === NEW) return [];
    const actions: PageAction[] = [];
    if (!writeLock && target) {
      actions.push({ id: 'copy', label: t('data.taxonomies.copy'), icon: Copy, onSelect: () => navigate(newTaxonomyPath(target)) });
    }
    if (!writeLock && !target) {
      if (taxonomyCount > 1) {
        actions.push({ id: 'reorder', label: t('data.taxonomies.reorder'), icon: ArrowUpDown, onSelect: () => setOrderOpen(true) });
      }
      actions.push({ id: 'import', label: t('data.taxonomies.importAction'), icon: Upload, onSelect: () => navigate(TAXONOMY_IMPORT_PATH) });
    }
    if (exportAction && taxonomyCount > 0) actions.push(exportAction);
    return actions;
  }, [writeLock, target, taxonomyCount, exportAction, t, navigate]);
  usePageActions(pageActions);

  const commitUndoDelete = useCallback(() => {
    flushPendingViaMutation();
  }, [flushPendingViaMutation]);

  if (!target) {
    return (
      <>
        <TaxonomiesOverview structure={structure} writeLock={writeLock} />
        <TaxonomyOrderSheet open={orderOpen} onOpenChange={setOrderOpen} taxonomies={structure.data?.taxonomies ?? []} />
      </>
    );
  }

  if (target === NEW) {
    return (
      <Page>
        <NewTaxonomyForm
          taxonomies={structure.data?.taxonomies ?? []}
          from={params.get('from')}
          onCreated={(id) => navigate(dataTaxonomyPath(id), { replace: true })}
          onCancel={back}
        />
      </Page>
    );
  }

  return (
    <QueryState query={structure} loading={<ListSkeleton className="p-3.5" rows={6} />}>
      {(data) => {
        const currentTaxonomy = data.taxonomies.find((x) => x.id === target);
        if (!currentTaxonomy) {
          return <MutationError mutation={{ isError: true, error: new Error(t('data.taxonomies.notFound')) }} />;
        }

        const flat = flattenCategories(currentTaxonomy.categories);
        const topSummary = siblingWeightSummary(flat, currentTaxonomy.categories, TOP);
        const unassigned = unassignedVehicles(vehicles, flat);
        const hiddenIds = pendingUndoDelete ? new Set([pendingUndoDelete.id]) : undefined;

        // Desktop split view replaces history on category selection so Back leaves the mask in one click;
        // below lg (single pane) opening the first category pushes so Back returns to the tree list (#520).
        const open = (next?: string, nextParent?: string) =>
          navigate(dataTaxonomyPath(target, next, nextParent), { replace: isSplit || Boolean(category) });

        const handleRequestTreeDelete = (entry: FlatCategory) => {
          if (writeLock) return;
          if (entry.descendantCount === 0 && entry.node.assignments.length === 0) {
            // Empty category: flush any previous pending undo-delete, hide optimistically, offer 5s Undo.
            if (pendingUndoRef.current && pendingUndoRef.current.id !== entry.node.id) {
              flushPendingViaMutation();
            }
            if (category === entry.node.id) open();
            pendingUndoRef.current = { taxonomyId: currentTaxonomy.id, id: entry.node.id };
            setPendingUndoDelete({ taxonomyId: currentTaxonomy.id, id: entry.node.id, name: entry.node.name });
          } else {
            deleteMutation.reset();
            setConfirmTreeDelete(entry);
          }
        };

        const handleMove = (categoryId: string, nextParentId: string, position: number) => {
          if (writeLock) return;
          moveMutation.mutate([
            {
              op: 'category.update',
              input: {
                taxonomyId: currentTaxonomy.id,
                id: categoryId,
                parentId: nextParentId === TOP ? currentTaxonomy.id : nextParentId,
                position,
              },
            },
          ]);
        };

        return (
          <Page>
            <MaskLayout
              asideWidth={{ initial: 380, min: 260, max: 900 }}
              header={
                <PageHeader
                  variant="detail"
                  compact
                  title={currentTaxonomy.name}
                  actionsLayout="stack"
                  editableTitle={{
                    disabled: Boolean(writeLock),
                    busy: renameMutation.isPending,
                    error: renameMutation,
                    onResetError: renameMutation.reset,
                    editLabel: t('data.taxonomies.renameClassification'),
                    editing: editingTitle,
                    onEditingChange: setEditingTitle,
                    onSave: (nextName) =>
                      renameMutation.mutateAsync([
                        { op: 'taxonomy.update', input: { id: currentTaxonomy.id, name: nextName } },
                      ]),
                  }}
                  subtitle={
                    <TaxonomyStatusPills
                      hasCategories={flat.length > 0}
                      summary={topSummary}
                      unassignedCount={unassigned.length}
                      readOnly={Boolean(writeLock)}
                      onOpenQuickAssign={() => setQuickAssignOpen(true)}
                    />
                  }
                  actions={
                    !writeLock ? (
                      <>
                        <Button
                          type="button"
                          variant="danger"
                          size="sm"
                          onClick={() => {
                            deleteMutation.reset();
                            setDeleteTaxOpen(true);
                          }}
                        >
                          <Trash2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          {t('data.taxonomies.deleteClassification')}
                        </Button>
                        <PrimaryAction
                          label={t('data.taxonomies.newCategory')}
                          onClick={() => open(NEW)}
                          fab={!category && !pendingUndoDelete}
                        />
                      </>
                    ) : undefined
                  }
                />
              }
              selected={Boolean(category)}
              emptyHint={currentTaxonomy.categories.length > 0 ? t('data.taxonomies.selectHint') : undefined}
              list={
                <TaxonomyTree
                  taxonomyId={currentTaxonomy.id}
                  root={currentTaxonomy.categories}
                  flat={flat}
                  hiddenIds={hiddenIds}
                  selectedCategoryId={category}
                  readOnly={Boolean(writeLock)}
                  unassignedCount={unassigned.length}
                  moveError={moveMutation.isError ? moveMutation : deleteMutation.isError ? deleteMutation : undefined}
                  onSelect={(id) => open(id)}
                  onAddChild={(pid) => open(NEW, pid)}
                  onRequestDelete={handleRequestTreeDelete}
                  onMove={handleMove}
                  onOpenQuickAssign={() => setQuickAssignOpen(true)}
                  onSort={() => setOrderOpen(true)}
                />
              }
              editor={
                category ? (
                  <CategoryEditor
                    key={`${category}:${parent ?? ''}`}
                    taxonomy={currentTaxonomy}
                    flat={flat}
                    vehicles={vehicles}
                    categoryId={category}
                    parentId={parent}
                    onAddSubcategory={(pid) => open(NEW, pid)}
                    onSaved={(id) => open(id)}
                    onDeleted={() => open()}
                  />
                ) : null
              }
            />

            {!category && !writeLock && <FabSpacer />}

            <CategoryOrderSheet open={orderOpen} onOpenChange={setOrderOpen} taxonomy={currentTaxonomy} flat={flat} />

            <QuickAssignUnassignedSheet
              open={quickAssignOpen}
              onOpenChange={setQuickAssignOpen}
              taxonomy={currentTaxonomy}
              flat={flat}
              unassigned={unassigned}
            />

            <ConfirmDialog
              open={deleteTaxOpen}
              onOpenChange={setDeleteTaxOpen}
              title={t('data.accounts.deleteTitle', { name: currentTaxonomy.name })}
              description={t('data.taxonomies.deleteTaxonomyText')}
              confirmLabel={t('data.delete')}
              cancelLabel={t('data.cancel')}
              tone="danger"
              busy={deleteMutation.isPending}
              error={deleteMutation.isError ? deleteMutation.error : undefined}
              onConfirm={() =>
                deleteMutation.mutate([{ op: 'taxonomy.delete', input: { id: currentTaxonomy.id } }], {
                  onSuccess: () => {
                    setDeleteTaxOpen(false);
                    back();
                  },
                })
              }
            />

            <ConfirmDialog
              open={Boolean(confirmTreeDelete)}
              onOpenChange={(next) => {
                if (!next) setConfirmTreeDelete(null);
              }}
              title={t('data.accounts.deleteTitle', { name: confirmTreeDelete?.node.name ?? '' })}
              description={
                confirmTreeDelete
                  ? t('data.taxonomies.deleteCategoryImpact', {
                      subcategoriesText: t('data.taxonomies.subcategoriesImpact', {
                        count: confirmTreeDelete.descendantCount,
                      }),
                      assignmentsText: t('data.taxonomies.assignmentsImpact', {
                        count: confirmTreeDelete.subtreeAssignments,
                      }),
                    })
                  : t('data.taxonomies.deleteCategoryText')
              }
              confirmLabel={t('data.delete')}
              cancelLabel={t('data.cancel')}
              tone="danger"
              busy={deleteMutation.isPending}
              error={deleteMutation.isError ? deleteMutation.error : undefined}
              onConfirm={() => {
                if (!confirmTreeDelete) return;
                const id = confirmTreeDelete.node.id;
                deleteMutation.mutate([{ op: 'category.delete', input: { taxonomyId: currentTaxonomy.id, id } }], {
                  onSuccess: () => {
                    setConfirmTreeDelete(null);
                    if (category === id) open();
                  },
                });
              }}
            />

            <Snackbar
              message={
                pendingUndoDelete
                  ? t('data.taxonomies.categoryDeletedToast', { name: pendingUndoDelete.name })
                  : null
              }
              actionLabel={t('common.undo')}
              onAction={() => {
                pendingUndoRef.current = null;
                setPendingUndoDelete(null);
              }}
              onTimeout={commitUndoDelete}
            />
          </Page>
        );
      }}
    </QueryState>
  );
}

interface TaxonomyOverviewRow {
  taxonomy: StructureTaxonomy;
  categoryCount: number;
  assignedCount: number;
}

function TaxonomiesOverview({
  structure,
  writeLock,
}: {
  structure: ReturnType<typeof useTaxonomyStructureQuery>;
  writeLock: string | undefined;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const deleteMutation = useDataChangesMutation();
  const [deleteTarget, setDeleteTarget] = useState<StructureTaxonomy | null>(null);

  const rows = useMemo<TaxonomyOverviewRow[]>(() => {
    const list = structure.data?.taxonomies ?? [];
    return list.map((taxonomy) => {
      const flat = flattenCategories(taxonomy.categories);
      const assignedUuids = new Set<string>();
      for (const item of flat) {
        for (const a of item.node.assignments) assignedUuids.add(a.uuid);
      }
      return {
        taxonomy,
        categoryCount: flat.length,
        assignedCount: assignedUuids.size,
      };
    });
  }, [structure.data]);

  return (
    <Page>
      <PageHeader
        title={t('data.taxonomies.title')}
        actionsLayout="inline"
        actionsHiddenOnMobile
        actions={
          !writeLock ? (
            <PrimaryAction
              label={t('data.taxonomies.new')}
              onClick={() => navigate(dataTaxonomyPath(NEW))}
            />
          ) : undefined
        }
      />

      {writeLock && <Notice tone="warning">{writeLock}</Notice>}

      <QueryState query={structure} loading={<ListSkeleton className="p-3.5" rows={5} />}>
        {() => (
          <PageSection>
            <PagedList
              rows={rows}
              rowType="object"
              getRowKey={(r) => r.taxonomy.id}
              getRowHref={(r) => dataTaxonomyPath(r.taxonomy.id)}
              onRowClick={(r) => navigate(dataTaxonomyPath(r.taxonomy.id))}
              getRowAriaLabel={(r) =>
                `${r.taxonomy.name}, ${t('data.taxonomies.categoryCount', { count: r.categoryCount })}, ${t('data.taxonomies.assignedVehicleCount', { count: r.assignedCount })}`
              }
              emptyTitle={t('data.taxonomies.none')}
              removable={
                writeLock
                  ? undefined
                  : {
                      confirm: true,
                      onRemove: (r) => {
                        deleteMutation.reset();
                        setDeleteTarget(r.taxonomy);
                      },
                      label: (r) => t('data.taxonomies.deleteClassificationFor', { name: r.taxonomy.name }),
                    }
              }
              columns={[
                {
                  id: 'name',
                  header: t('data.taxonomies.name'),
                  fill: true,
                  cell: (r) => <div className="font-medium text-fg truncate">{r.taxonomy.name}</div>,
                },
                {
                  id: 'categories',
                  header: t('data.taxonomies.categoriesColumn'),
                  align: 'right',
                  cellClassName: 'tabular-nums text-fg-muted whitespace-nowrap',
                  cell: (r) => r.categoryCount,
                },
                {
                  id: 'assigned',
                  header: t('data.taxonomies.assigned'),
                  align: 'right',
                  cellClassName: 'tabular-nums text-fg-muted whitespace-nowrap',
                  cell: (r) => r.assignedCount,
                },
              ]}
              renderMobileRow={(r) => ({
                main: (
                  <MaskRow
                    name={r.taxonomy.name}
                    facts={[
                      [
                        t('data.taxonomies.categoryCount', { count: r.categoryCount }),
                        t('data.taxonomies.assignedVehicleCount', { count: r.assignedCount }),
                      ].join(' · '),
                    ]}
                  />
                ),
              })}
            />
          </PageSection>
        )}
      </QueryState>

      {!writeLock && <FabSpacer />}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(next) => {
          if (!next) setDeleteTarget(null);
        }}
        title={t('data.accounts.deleteTitle', { name: deleteTarget?.name ?? '' })}
        description={t('data.taxonomies.deleteTaxonomyText')}
        confirmLabel={t('data.delete')}
        cancelLabel={t('data.cancel')}
        tone="danger"
        busy={deleteMutation.isPending}
        error={deleteMutation.isError ? deleteMutation.error : undefined}
        onConfirm={() => {
          if (!deleteTarget) return;
          deleteMutation.mutate([{ op: 'taxonomy.delete', input: { id: deleteTarget.id } }], {
            onSuccess: () => setDeleteTarget(null),
          });
        }}
      />
    </Page>
  );
}

function TaxonomyStatusPills({
  hasCategories,
  summary,
  unassignedCount,
  readOnly,
  onOpenQuickAssign,
}: {
  hasCategories: boolean;
  summary: ReturnType<typeof siblingWeightSummary>;
  unassignedCount: number;
  readOnly: boolean;
  onOpenQuickAssign: () => void;
}) {
  const { t } = useTranslation();
  const { locale } = usePortfolio();

  const showWeightBadge = hasCategories && !summary.unconfigured;
  const showUnassigned = hasCategories && unassignedCount > 0;
  if (!showWeightBadge && !showUnassigned) return null;

  return (
    <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
      {showWeightBadge && (
        <Badge
          variant={
            summary.status === 'complete' ? 'positive' : summary.status === 'over' ? 'negative' : 'warning'
          }
          className="tabular-nums"
        >
          {summary.status === 'complete' && <Check className="h-3 w-3 shrink-0" aria-hidden="true" />}
          {summary.status === 'complete'
            ? t('data.taxonomies.weightComplete')
            : summary.status === 'under'
              ? t('data.taxonomies.weightUnderSummary', {
                  allocated: toPercent(summary.total, locale),
                  remaining: toPercent(summary.remaining, locale),
                })
              : t('data.taxonomies.weightOverSummary', {
                  allocated: toPercent(summary.total, locale),
                  over: toPercent(summary.overBy, locale),
                })}
        </Badge>
      )}
      {showUnassigned &&
        (readOnly ? (
          <Badge variant="default" className="tabular-nums">
            {t('data.taxonomies.unassignedCount', { count: unassignedCount })}
          </Badge>
        ) : (
          <Button
            type="button"
            variant="pill"
            size="pill"
            onClick={onOpenQuickAssign}
            className="border border-border bg-surface text-fg-muted hover:text-fg tabular-nums"
          >
            {t('data.taxonomies.unassignedCount', { count: unassignedCount })}
          </Button>
        ))}
    </div>
  );
}

interface NewTaxonomyValues {
  /** Null = the suggested name of a copy. */
  name: string | null;
  template: string;
}

function NewTaxonomyForm({
  taxonomies,
  from,
  onCreated,
  onCancel,
}: {
  taxonomies: readonly StructureTaxonomy[];
  /** Id of the classification to copy, preselected. */
  from: string | null;
  onCreated: (id: string) => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const mutation = useDataChangesMutation();
  const { selectedFileId } = usePortfolio();
  const preselected = taxonomies.some((x) => x.id === from) ? COPY + from : EMPTY;
  const stored = useMemo<NewTaxonomyValues>(() => ({ name: null, template: preselected }), [preselected]);
  const draft = useDraft<NewTaxonomyValues>(`folio.draft.${selectedFileId}.taxonomy.${NEW}.${from ?? ''}`, stored);
  const { template } = draft.values;
  const copied = taxonomies.find((x) => COPY + x.id === template);
  const suggested = copied
    ? freeName(t('data.taxonomies.copyName', { name: copied.name }), taxonomies.map((x) => x.name), MAX_TAXONOMY_NAME)
    : '';
  const name = draft.values.name ?? suggested;
  return (
    <EditorPane
      formId="taxonomy-new"
      variant="detail"
      title={t('data.taxonomies.new')}
      isNew
      draft={null}
      dirty={Boolean(name.trim()) || template !== EMPTY}
      saving={mutation.isPending}
      canSave={Boolean(name.trim()) || (template !== EMPTY && !copied)}
      mutation={mutation}
      onDiscard={() => {
        draft.reset();
        onCancel();
      }}
      onSubmit={() =>
        draft.save(
          mutation,
          [
            copied
              ? { op: 'taxonomy.copy', input: { id: copied.id, name: name.trim() } }
              : {
                  op: 'taxonomy.create',
                  input: { name: name.trim() || undefined, template: template === EMPTY ? undefined : template },
                },
          ],
          { onSuccess: (res) => res.results[0]?.uuid && onCreated(res.results[0].uuid) },
        )
      }
    >
      <FormField label={t('data.taxonomies.template')}>
        {(f) => (
          <Select value={template} onValueChange={(next) => draft.set('template', next)}>
            <SelectTrigger {...f} className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={EMPTY}>{t('data.taxonomies.emptyTemplate')}</SelectItem>
              {TEMPLATES.map((id) => (
                <SelectItem key={id} value={id}>
                  {t(`data.taxonomies.templates.${id}`)}
                </SelectItem>
              ))}
              {taxonomies.map((x) => (
                <SelectItem key={x.id} value={COPY + x.id}>
                  {t('data.taxonomies.copyOf', { name: x.name })}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </FormField>
      <FormField
        label={t('data.taxonomies.name')}
        hint={template !== EMPTY && !copied ? t('data.taxonomies.nameFromTemplate') : undefined}
      >
        {(f) => <Input {...f} autoFocus value={name} maxLength={MAX_TAXONOMY_NAME} onChange={(e) => draft.set('name', e.target.value)} />}
      </FormField>
    </EditorPane>
  );
}

interface CategoryValues {
  name: string;
  color: string;
  weight: string;
  parentId: string;
  note: string;
}

function CategoryEditor({
  taxonomy,
  flat,
  vehicles,
  categoryId,
  parentId,
  onAddSubcategory,
  onSaved,
  onDeleted,
}: {
  taxonomy: StructureTaxonomy;
  flat: readonly FlatCategory[];
  vehicles: readonly VehicleRef[];
  categoryId: string;
  parentId?: string;
  onAddSubcategory: (parentId: string) => void;
  onSaved: (id: string) => void;
  onDeleted: () => void;
}) {
  const { t } = useTranslation();
  const { selectedFileId, locale, language } = usePortfolio();
  const isSplit = useMediaQuery(FROM_DESKTOP);
  const writeLock = useWriteLockReason();
  const mutation = useDataChangesMutation();
  const assignMutation = useDataChangesMutation();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [assignSheetOpen, setAssignSheetOpen] = useState(false);

  const isNew = categoryId === NEW;
  const entry = flat.find((c) => c.node.id === categoryId);
  const node: StructureCategory | undefined = entry?.node;
  const initialParent = isNew
    ? parentId && flat.some((c) => c.node.id === parentId)
      ? parentId
      : TOP
    : (entry?.parentId ?? TOP);
  const parentNode = flat.find((c) => c.node.id === initialParent)?.node;
  const draftPrefix = `folio.draft.${selectedFileId}.category.${taxonomy.id}.${categoryId}.`;

  const stored = useMemo<CategoryValues>(
    () => ({
      name: node?.name ?? '',
      color: node?.color ?? parentNode?.color ?? '#818cf8',
      weight: toPercent(node ? node.weight : freeWeight(flat, taxonomy.categories, initialParent), locale),
      parentId: initialParent,
      note: node?.note ?? '',
    }),
    [node, parentNode, flat, taxonomy.categories, initialParent, locale],
  );
  const draft = useDraft<CategoryValues>(`${draftPrefix}${language}`, stored, { clearPrefix: draftPrefix });
  const v = draft.values;
  const weightParsed = v.weight.trim() === '' ? null : parsePercentInput(v.weight, locale);
  const weight = weightParsed?.kind === 'ok' ? weightParsed.weight : null;
  const weightError =
    weightParsed?.kind === 'range'
      ? t('data.taxonomies.weightRangeError')
      : weightParsed?.kind === 'nan'
        ? t('data.numberProblems.notANumber')
        : weightParsed === null
          ? t('data.numberProblems.missing')
          : null;
  const normalizedColor = normalizeHex(v.color) ?? '#818cf8';

  const assignmentsMap = useMemo(() => buildVehicleAssignmentsMap(flat), [flat]);
  const vehiclesById = useMemo(() => new Map(vehicles.map((x) => [x.uuid, x])), [vehicles]);

  if (!isNew && !node) {
    return <MutationError mutation={{ isError: true, error: new Error(t('data.taxonomies.categoryNotFound')) }} />;
  }

  // A category cannot move below itself.
  const descendants = isNew ? new Set<string>() : descendantIdsOf(flat, categoryId);
  const parentChoices = flat.filter((c) => c.node.id !== categoryId && !descendants.has(c.node.id));
  const currentParentEntry = v.parentId === TOP ? undefined : flat.find((c) => c.node.id === v.parentId);
  const currentParentColor = currentParentEntry?.node.color ?? undefined;
  const siblingColors = flat
    .filter((c) => c.parentId === v.parentId && c.node.id !== categoryId)
    .map((c) => c.node.color);

  const siblingSummary = siblingWeightSummary(flat, taxonomy.categories, v.parentId, {
    categoryId: isNew ? undefined : categoryId,
    weight,
  });
  const remainingFill = fillRemainingWeight(
    flat,
    taxonomy.categories,
    v.parentId,
    isNew ? undefined : categoryId,
    weight,
  );
  const progressPct = Math.min(100, siblingSummary.total / 100);

  // Build informative subtitle line for the inspector header.
  const subtitleParts: string[] = [];
  if (isNew) {
    subtitleParts.push(
      currentParentEntry
        ? t('data.taxonomies.subcategoryOf', { name: currentParentEntry.node.name })
        : t('data.taxonomies.topLevel'),
    );
  } else if (entry) {
    subtitleParts.push(currentParentEntry ? currentParentEntry.path : t('data.taxonomies.topLevel'));
    if (entry.node.children.length > 0) {
      subtitleParts.push(t('data.taxonomies.subcategoryCount', { count: entry.node.children.length }));
    }
    if (entry.node.assignments.length > 0) {
      subtitleParts.push(t('data.taxonomies.assignedVehicleCount', { count: entry.node.assignments.length }));
    }
  }

  const save = () => {
    const targetParent = v.parentId === TOP ? taxonomy.id : v.parentId;
    let change: Change;
    if (isNew) {
      change = {
        op: 'category.create',
        input: {
          taxonomyId: taxonomy.id,
          parentId: v.parentId === TOP ? undefined : v.parentId,
          name: v.name.trim(),
          color: v.color,
          note: v.note.trim() || undefined,
          weight: weight ?? undefined,
        },
      };
    } else {
      const c = draft.changed;
      const input: Record<string, unknown> = { taxonomyId: taxonomy.id, id: categoryId };
      if (c.name !== undefined) input.name = v.name.trim();
      if (c.color !== undefined) input.color = v.color;
      if (c.note !== undefined) input.note = v.note.trim();
      if (c.weight !== undefined && weight !== null) input.weight = weight;
      if (c.parentId !== undefined) input.parentId = targetParent;
      change = { op: 'category.update', input };
    }
    draft.save(mutation, [change], {
      onSuccess: (res) => {
        const id = isNew ? res.results[0]?.uuid : categoryId;
        if (id) onSaved(id);
      },
    });
  };

  const handleUpdateVehicleShare = (vehicleUuid: string, nextWeight: number) => {
    const change = buildSetCategoryAssignmentChange(taxonomy.id, flat, categoryId, vehicleUuid, nextWeight);
    assignMutation.mutate([change]);
  };

  const handleRemoveVehicle = (vehicleUuid: string) => {
    const change = buildSetCategoryAssignmentChange(taxonomy.id, flat, categoryId, vehicleUuid, null);
    assignMutation.mutate([change]);
  };

  const handleUseForRebalancing = (uuid: string, used: boolean) =>
    assignMutation.mutate([{ op: 'taxonomy.setRebalancing', input: { taxonomyId: taxonomy.id, vehicles: [{ uuid, used }] } }]);

  return (
    <>
      <EditorPane
        formId="category-editor"
        title={isNew ? t('data.taxonomies.newCategory') : v.name || (node?.name ?? '')}
        titleLeading={
          <span
            aria-hidden="true"
            className="h-3.5 w-3.5 rounded-full shrink-0 ring-1 ring-inset ring-black/15 dark:ring-white/20"
            style={{ backgroundColor: normalizedColor }}
          />
        }
        subtitle={
          subtitleParts.length > 0 ? (
            <p className="text-xs text-fg-muted mt-0.5 truncate tabular-nums">{subtitleParts.join(' · ')}</p>
          ) : undefined
        }
        headerActions={
          !isNew && !writeLock ? (
            <Button type="button" variant="secondary" size="sm" onClick={() => onAddSubcategory(categoryId)}>
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              {t('data.taxonomies.addSubcategory')}
            </Button>
          ) : undefined
        }
        isNew={isNew}
        draft={draft}
        dirty={draft.dirty}
        saving={mutation.isPending}
        canSave={Boolean(v.name.trim()) && weight !== null}
        mutation={mutation}
        onDiscard={() => {
          draft.reset();
          mutation.reset();
          if (isNew) onDeleted();
        }}
        onDelete={() => setConfirmDelete(true)}
        onSubmit={save}
      >
        <FormField label={t('data.taxonomies.name')}>
          {(f) => (
            <Input
              {...f}
              autoFocus={isNew}
              value={v.name}
              maxLength={200}
              onChange={(e) => draft.set('name', e.target.value)}
            />
          )}
        </FormField>

        <FieldRow>
          <FormField label={t('data.taxonomies.color')}>
            {(f) => (
              <div className="space-y-2">
                <ColorPicker
                  {...f}
                  value={v.color}
                  onChange={(next) => draft.set('color', next)}
                  parentColor={currentParentColor}
                  usedColors={siblingColors}
                  disabled={Boolean(writeLock)}
                  className="w-full justify-between"
                />
                <div
                  role="group"
                  aria-label={t('data.taxonomies.quickColors')}
                  className="flex items-center gap-1 flex-wrap"
                >
                  {QUICK_SWATCHES.map((swatch) => {
                    const active = swatch.hex === normalizedColor;
                    const colorName = t(`colorPicker.colors.${swatch.key}`);
                    return (
                      <button
                        key={swatch.key}
                        type="button"
                        disabled={Boolean(writeLock)}
                        aria-pressed={active}
                        aria-label={colorName}
                        title={colorName}
                        onClick={() => draft.set('color', swatch.hex)}
                        className="inline-flex h-7 w-7 tap:h-11 tap:w-11 items-center justify-center rounded-full cursor-pointer transition-transform active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                      >
                        <span
                          aria-hidden="true"
                          style={{ backgroundColor: swatch.hex }}
                          className={cn(
                            'flex h-6 w-6 items-center justify-center rounded-full',
                            active
                              ? 'ring-2 ring-fg ring-offset-2 ring-offset-surface'
                              : 'ring-1 ring-inset ring-black/15 dark:ring-white/20 hover:scale-110 transition-transform',
                          )}
                        >
                          {active && (
                            <Check
                              className="h-3.5 w-3.5 stroke-[2.5]"
                              style={{ color: contrastInkFor(swatch.hex) }}
                            />
                          )}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </FormField>

          <FormField
            label={t('data.taxonomies.weight')}
            error={weightError}
          >
            {(f) => (
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <div className="relative flex-1 min-w-0">
                    <Input
                      {...f}
                      inputMode="decimal"
                      autoComplete="off"
                      value={v.weight}
                      onChange={(e) => draft.set('weight', e.target.value)}
                      className="tabular-nums text-right pr-7"
                    />
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-fg-muted"
                    >
                      %
                    </span>
                  </div>
                  {!siblingSummary.unconfigured && remainingFill.addable > 0 && !writeLock && (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => draft.set('weight', toPercent(remainingFill.nextWeight, locale))}
                      className="shrink-0 tabular-nums"
                    >
                      {t('data.taxonomies.fillRemaining', {
                        percent: toPercent(remainingFill.addable, locale),
                      })}
                    </Button>
                  )}
                </div>

                {/* Sibling allocation bar & status text (suppressed when siblings sit at PP's unconfigured default) */}
                {siblingSummary.unconfigured ? (
                  <p className="text-[11px] text-fg-muted">{t('data.taxonomies.weightOptionalHint')}</p>
                ) : (
                  <div className="space-y-1">
                    <div className="h-1.5 w-full rounded-full bg-surface-hover overflow-hidden" aria-hidden="true">
                      <div
                        className={cn(
                          'h-full rounded-full transition-[width] duration-200',
                          siblingSummary.status === 'complete'
                            ? 'bg-positive'
                            : siblingSummary.status === 'over'
                              ? 'bg-negative'
                              : 'bg-accent',
                        )}
                        style={{ width: `${progressPct}%` }}
                      />
                    </div>
                    <div className="flex items-center justify-between text-[11px] tabular-nums">
                      <span className="text-fg-muted">
                        {t('data.taxonomies.levelTotal', { percent: toPercent(siblingSummary.total, locale) })}
                      </span>
                      <span
                        className={cn(
                          'font-medium',
                          siblingSummary.status === 'complete'
                            ? 'text-positive'
                            : siblingSummary.status === 'over'
                              ? 'text-negative'
                              : 'text-warning',
                        )}
                      >
                        {siblingSummary.status === 'complete'
                          ? t('data.taxonomies.weightComplete')
                          : siblingSummary.status === 'under'
                            ? t('data.taxonomies.weightRemaining', {
                                percent: toPercent(siblingSummary.remaining, locale),
                              })
                            : t('data.taxonomies.weightOver', {
                                percent: toPercent(siblingSummary.overBy, locale),
                              })}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            )}
          </FormField>
        </FieldRow>

        <FormField
          label={t('data.taxonomies.parent')}
          hint={!writeLock && isSplit ? t('data.taxonomies.parentDragHint') : undefined}
        >
          {(f) => (
            <Select
              value={v.parentId}
              disabled={Boolean(writeLock)}
              onValueChange={(next) => {
                if (isNew) {
                  draft.set(
                    'weight',
                    weightOnParentChange(flat, taxonomy.categories, v.parentId, next, v.weight, locale),
                  );
                }
                draft.set('parentId', next);
              }}
            >
              <SelectTrigger {...f} className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={TOP}>
                  {t('data.taxonomies.topLevelNamed', { name: taxonomy.name })}
                </SelectItem>
                {parentChoices.map((c) => (
                  <SelectItem key={c.node.id} value={c.node.id}>
                    {c.path}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </FormField>

        <NoteField label={t('sheet.note')} value={v.note} onChange={(next) => draft.set('note', next)} />

        {/* Interactive assigned securities & cash accounts inside the inspector */}
        {!isNew && node && (
          <div className="border-t border-border pt-4 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                {isSplit ? (
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-fg-muted">
                    {t('data.taxonomies.assignedSection')}
                  </h3>
                ) : (
                  <h2 className="text-xs font-semibold uppercase tracking-wide text-fg-muted">
                    {t('data.taxonomies.assignedSection')}
                  </h2>
                )}
                <Badge variant="default" className="tabular-nums shrink-0">
                  {node.assignments.length}
                </Badge>
              </div>
              {!writeLock && (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setAssignSheetOpen(true)}
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  {t('data.taxonomies.assignVehicles')}
                </Button>
              )}
            </div>

            <MutationError mutation={assignMutation} />

            {node.assignments.length === 0 ? (
              <p className="text-sm text-fg-muted py-1">{t('data.taxonomies.noAssignedVehicles')}</p>
            ) : (
              <ul className="divide-y divide-border/70 rounded-lg border border-border bg-surface-subtle/30">
                {node.assignments.map((assignment) => {
                  const otherWeight = vehicleOtherAssignedWeight(assignmentsMap, assignment.uuid, categoryId);
                  const maxAllowed = Math.max(1, 10000 - otherWeight);
                  const meta = vehiclesById.get(assignment.uuid);
                  return (
                    <AssignedVehicleRow
                      key={`${assignment.uuid}:${assignment.weight}`}
                      assignment={assignment}
                      sublabel={meta?.sublabel}
                      maxAllowed={maxAllowed}
                      otherWeight={otherWeight}
                      readOnly={Boolean(writeLock)}
                      busy={assignMutation.isPending}
                      onCommitShare={(w) => handleUpdateVehicleShare(assignment.uuid, w)}
                      onRemove={() => handleRemoveVehicle(assignment.uuid)}
                      onUseForRebalancing={(used) => handleUseForRebalancing(assignment.uuid, used)}
                    />
                  );
                })}
              </ul>
            )}
            {node.assignments.length > 0 && (
              <p className="text-xs text-fg-muted">{t('data.taxonomies.useForRebalancingHint')}</p>
            )}
          </div>
        )}
      </EditorPane>

      {!isNew && node && (
        <AssignVehiclesSheet
          open={assignSheetOpen}
          onOpenChange={setAssignSheetOpen}
          taxonomy={taxonomy}
          flat={flat}
          categoryId={categoryId}
          categoryName={node.name}
          vehicles={vehicles}
        />
      )}

      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={t('data.accounts.deleteTitle', { name: node?.name ?? '' })}
        description={
          entry && (entry.descendantCount > 0 || entry.subtreeAssignments > 0)
            ? t('data.taxonomies.deleteCategoryImpact', {
                subcategoriesText: t('data.taxonomies.subcategoriesImpact', {
                  count: entry.descendantCount,
                }),
                assignmentsText: t('data.taxonomies.assignmentsImpact', {
                  count: entry.subtreeAssignments,
                }),
              })
            : t('data.taxonomies.deleteCategoryText')
        }
        confirmLabel={t('data.delete')}
        cancelLabel={t('data.cancel')}
        tone="danger"
        busy={mutation.isPending}
        error={mutation.isError ? mutation.error : undefined}
        onConfirm={() =>
          draft.save(mutation, [{ op: 'category.delete', input: { taxonomyId: taxonomy.id, id: categoryId } }], {
            onSuccess: () => {
              setConfirmDelete(false);
              onDeleted();
            },
          })
        }
      />
    </>
  );
}

function AssignedVehicleRow({
  assignment,
  sublabel,
  maxAllowed,
  otherWeight,
  readOnly,
  busy,
  onCommitShare,
  onRemove,
  onUseForRebalancing,
}: {
  assignment: StructureAssignment;
  sublabel?: string;
  maxAllowed: number;
  otherWeight: number;
  readOnly: boolean;
  busy: boolean;
  onCommitShare: (weight: number) => void;
  onRemove: () => void;
  onUseForRebalancing: (used: boolean) => void;
}) {
  const { t } = useTranslation();
  const { locale } = usePortfolio();
  const initialText = toPercent(assignment.weight, locale);
  const [text, setText] = useState(initialText);

  useEffect(() => {
    setText(initialText);
  }, [initialText]);

  const parsed = fromPercent(text, locale);
  const outOfRange = parsed === null || parsed <= 0 || parsed > maxAllowed;
  const changed = parsed !== null && parsed !== assignment.weight;

  const commit = () => {
    if (readOnly || busy) return;
    if (outOfRange) {
      setText(initialText);
      return;
    }
    if (changed && parsed !== null) {
      onCommitShare(parsed);
    }
  };

  return (
    <li className="px-3 py-2">
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 min-w-0">
            {assignment.kind === 'ACCOUNT' ? (
              <Landmark className="h-3.5 w-3.5 text-fg-subtle shrink-0" aria-hidden="true" />
            ) : (
              <Layers className="h-3.5 w-3.5 text-fg-subtle shrink-0" aria-hidden="true" />
            )}
            <span className="truncate text-sm font-medium text-fg">{assignment.name}</span>
          </div>
          {(sublabel || otherWeight > 0) && (
            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-fg-muted tabular-nums">
              {sublabel && <span className="truncate max-w-full">{sublabel}</span>}
              {sublabel && otherWeight > 0 && <span aria-hidden="true">·</span>}
              {otherWeight > 0 && (
                <span>{t('data.taxonomies.otherCategoriesShare', { percent: toPercent(otherWeight, locale) })}</span>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <div className="relative w-20">
            <Input
              aria-label={t('data.taxonomies.shareForVehicle', { name: assignment.name })}
              inputMode="decimal"
              autoComplete="off"
              disabled={readOnly || busy}
              aria-invalid={outOfRange || undefined}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onBlur={commit}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  commit();
                } else if (e.key === 'Escape') {
                  setText(initialText);
                }
              }}
              className="h-8 tap:h-11 pr-5 text-right text-xs tap:text-sm tabular-nums"
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-xs text-fg-muted"
            >
              %
            </span>
          </div>

          {!readOnly && (
            <Button
              type="button"
              variant="danger"
              size="iconSm"
              disabled={busy}
              aria-label={t('data.taxonomies.removeAssignmentFor', { name: assignment.name })}
              title={t('data.taxonomies.removeAssignment')}
              onClick={onRemove}
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </Button>
          )}
        </div>
      </div>
      {outOfRange && text !== initialText && (
        <p role="alert" className="mt-1 text-[11px] text-negative tabular-nums">
          {t('data.taxonomies.shareRangeError', { max: toPercent(maxAllowed, locale) })}
        </p>
      )}
      <div role="group" aria-label={assignment.name}>
        <Switch
          checked={assignment.usedForRebalancing}
          disabled={readOnly || busy}
          onCheckedChange={onUseForRebalancing}
          label={t('data.taxonomies.useForRebalancing')}
          className="w-full justify-between"
        />
      </div>
    </li>
  );
}
