import { useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Pencil, Plus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { Change, StructureCategory, StructureTaxonomy } from '@/api/types';
import { EditorPane, MaskLayout, NoteField, NumberField } from '@/components/maintenance/MaskLayout';
import { Page, PageSection } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/Button';
import { DialogClose, ModalDialog } from '@/components/ui/Dialog';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { PagedList } from '@/components/ui/PagedList';
import { ListSkeleton, MutationError, QueryState } from '@/components/ui/QueryState';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/Select';
import { useBack } from '@/hooks/useAppNavigation';
import { useDraft } from '@/hooks/useDraft';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useDataChangesMutation, useTaxonomyStructureQuery, useWriteLockReason } from '@/hooks/useQueries';
import { flattenCategories, freeWeight, fromPercent, toPercent, TOP_LEVEL, weightOnParentChange, type FlatCategory } from '@/lib/taxonomyForm';
import { dataTaxonomyPath } from '@/lib/routes';

const NEW = 'new';
const TOP = TOP_LEVEL;
/** PP's taxonomy templates (TaxonomyOps), in PP's menu order. */
const TEMPLATES = ['assetclasses', 'regions', 'regions-msci', 'industry-gics', 'industry-gics-1st-level', 'industry-simple', 'kommer', 'security-type'] as const;
const EMPTY = '__empty';
/** `?category=` value that opens the taxonomy itself (rename, delete) instead of a category. */
const TAXONOMY = '__taxonomy';

/**
 * Classification mask: one taxonomy's category tree on the left, the selected category on the right (name,
 * colour, target weight, parent, note; its assigned securities and accounts). Opened from the Allocation
 * view's ⋯ menu; without a selected category the editor shows the taxonomy itself (rename, delete).
 */
export function DataTaxonomiesPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const back = useBack();
  const { target = NEW } = useParams<{ target: string }>();
  const [params] = useSearchParams();
  const category = params.get('category') ?? undefined;
  const parent = params.get('parent') ?? undefined;
  const structure = useTaxonomyStructureQuery();
  const writeLock = useWriteLockReason();

  if (target === NEW) {
    return (
      <Page className="md:max-w-3xl">
        <NewTaxonomyForm onCreated={(id) => navigate(dataTaxonomyPath(id), { replace: true })} onCancel={back} />
      </Page>
    );
  }

  return (
    <QueryState query={structure} loading={<ListSkeleton className="p-3.5" rows={6} />}>
      {(data) => {
        const taxonomy = data.taxonomies.find((x) => x.id === target);
        if (!taxonomy) return <MutationError mutation={{ isError: true, error: new Error(t('data.taxonomies.notFound')) }} />;
        const flat = flattenCategories(taxonomy.categories);
        // Switching between open items replaces the entry; opening one from the list pushes it, so Back on
        // a phone returns to the list instead of leaving the mask (#520).
        const open = (next?: string, nextParent?: string) =>
          navigate(dataTaxonomyPath(target, next, nextParent), { replace: Boolean(category) });
        return (
          <Page>
            <PageHeader
              variant="detail"
              title={taxonomy.name}
              actions={
                <>
                  <Button variant="edit" size="sm" onClick={() => open(TAXONOMY)}>
                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                    {t('data.taxonomies.taxonomy')}
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => open(NEW, category && category !== NEW && category !== TAXONOMY ? category : undefined)}
                    disabled={Boolean(writeLock)}
                    title={writeLock}
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    {t('data.taxonomies.newCategory')}
                  </Button>
                </>
              }
            />
            <MaskLayout
              selected={Boolean(category)}
              emptyHint={t('data.taxonomies.selectHint')}
              list={
                <PagedList<FlatCategory>
                  rows={flat}
                  rowType="object"
                  getRowKey={(c) => c.node.id}
                  onRowClick={(c) => open(c.node.id)}
                  getRowAriaLabel={(c) => c.node.name}
                  getRowClassName={(c) => (c.node.id === category ? 'bg-accent/10' : undefined)}
                  emptyTitle={t('data.taxonomies.noCategories')}
                  columns={[
                    {
                      id: 'name',
                      header: t('data.taxonomies.category'),
                      fill: true,
                      cell: (c) => (
                        <span className="flex items-center gap-2 min-w-0" style={{ paddingLeft: `${c.depth * 14}px` }}>
                          <span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ background: c.node.color ?? 'var(--color-border)' }} aria-hidden="true" />
                          <span className="truncate">{c.node.name}</span>
                        </span>
                      ),
                    },
                  ]}
                />
              }
              editor={
                category === TAXONOMY ? (
                  <TaxonomyForm key={taxonomy.id} taxonomy={taxonomy} onDeleted={back} />
                ) : category ? (
                  <CategoryEditor
                    key={`${category}:${parent ?? ''}`}
                    taxonomy={taxonomy}
                    flat={flat}
                    categoryId={category}
                    parentId={parent}
                    onSaved={(id) => open(id)}
                    onDeleted={() => open()}
                  />
                ) : null
              }
            />
          </Page>
        );
      }}
    </QueryState>
  );
}

function NewTaxonomyForm({ onCreated, onCancel }: { onCreated: (id: string) => void; onCancel: () => void }) {
  const { t } = useTranslation();
  const mutation = useDataChangesMutation();
  const [name, setName] = useState('');
  const [template, setTemplate] = useState<string>(EMPTY);
  return (
    <EditorPane
      formId="taxonomy-new"
      variant="detail"
      title={t('data.taxonomies.new')}
      isNew
      dirty
      saving={mutation.isPending}
      canSave={Boolean(name.trim()) || template !== EMPTY}
      mutation={mutation}
      onDiscard={onCancel}
      onSubmit={() =>
        mutation.mutate(
          [{ op: 'taxonomy.create', input: { name: name.trim() || undefined, template: template === EMPTY ? undefined : template } }],
          { onSuccess: (res) => res.results[0]?.uuid && onCreated(res.results[0].uuid) },
        )
      }
    >
      <FormField label={t('data.taxonomies.template')}>
        {(f) => (
          <Select value={template} onValueChange={setTemplate}>
            <SelectTrigger {...f} className="w-full h-9 text-sm">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={EMPTY}>{t('data.taxonomies.emptyTemplate')}</SelectItem>
              {TEMPLATES.map((id) => (
                <SelectItem key={id} value={id}>
                  {t(`data.taxonomies.templates.${id}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </FormField>
      <FormField label={t('data.taxonomies.name')} hint={template !== EMPTY ? t('data.taxonomies.nameFromTemplate') : undefined}>
        {(f) => <Input {...f} autoFocus value={name} maxLength={200} onChange={(e) => setName(e.target.value)} />}
      </FormField>
    </EditorPane>
  );
}

function TaxonomyForm({ taxonomy, onDeleted }: { taxonomy: StructureTaxonomy; onDeleted: () => void }) {
  const { t } = useTranslation();
  const { selectedFileId } = usePortfolio();
  const mutation = useDataChangesMutation();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const stored = useMemo(() => ({ name: taxonomy.name }), [taxonomy.name]);
  const draft = useDraft(`folio.draft.${selectedFileId}.taxonomy.${taxonomy.id}`, stored);
  return (
    <>
      <EditorPane
        formId="taxonomy-edit"
        title={t('data.taxonomies.taxonomy')}
        isNew={false}
        dirty={draft.dirty}
        saving={mutation.isPending}
        canSave={Boolean(draft.values.name.trim())}
        mutation={mutation}
        onDiscard={() => {
          draft.reset();
          mutation.reset();
        }}
        onDelete={() => setConfirmDelete(true)}
        onSubmit={() =>
          mutation.mutate([{ op: 'taxonomy.update', input: { id: taxonomy.id, name: draft.values.name.trim() } }], {
            onSuccess: () => draft.reset(),
          })
        }
      >
        <FormField label={t('data.taxonomies.name')}>
          {(f) => <Input {...f} value={draft.values.name} maxLength={200} onChange={(e) => draft.set('name', e.target.value)} />}
        </FormField>
      </EditorPane>
      <ConfirmDelete
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={t('data.accounts.deleteTitle', { name: taxonomy.name })}
        text={t('data.taxonomies.deleteTaxonomyText')}
        busy={mutation.isPending}
        onConfirm={() =>
          mutation.mutate([{ op: 'taxonomy.delete', input: { id: taxonomy.id } }], {
            onSuccess: () => {
              draft.reset();
              onDeleted();
            },
            onSettled: () => setConfirmDelete(false),
          })
        }
      />
    </>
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
  categoryId,
  parentId,
  onSaved,
  onDeleted,
}: {
  taxonomy: StructureTaxonomy;
  flat: readonly FlatCategory[];
  categoryId: string;
  parentId?: string;
  onSaved: (id: string) => void;
  onDeleted: () => void;
}) {
  const { t } = useTranslation();
  const { selectedFileId, locale } = usePortfolio();
  const mutation = useDataChangesMutation();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const isNew = categoryId === NEW;
  const entry = flat.find((c) => c.node.id === categoryId);
  const node: StructureCategory | undefined = entry?.node;
  const initialParent = isNew ? (parentId && flat.some((c) => c.node.id === parentId) ? parentId : TOP) : (entry?.parentId ?? TOP);
  const parentNode = flat.find((c) => c.node.id === initialParent)?.node;
  const draftPrefix = `folio.draft.${selectedFileId}.category.${taxonomy.id}.${categoryId}.`;
  const stored = useMemo<CategoryValues>(
    () => ({
      name: node?.name ?? '',
      color: node?.color ?? parentNode?.color ?? '#6366f1',
      weight: toPercent(node ? node.weight : freeWeight(flat, taxonomy.categories, initialParent), locale),
      parentId: initialParent,
      note: node?.note ?? '',
    }),
    [node, parentNode, flat, taxonomy.categories, initialParent, locale],
  );
  const draft = useDraft<CategoryValues>(`${draftPrefix}${locale}`, stored, { clearPrefix: draftPrefix });
  const v = draft.values;
  const weight = fromPercent(v.weight, locale);

  if (!isNew && !node) {
    return <MutationError mutation={{ isError: true, error: new Error(t('data.taxonomies.categoryNotFound')) }} />;
  }
  // A category cannot move below itself.
  const descendants = new Set(entry ? flattenCategories(entry.node.children).map((c) => c.node.id) : []);
  const parentChoices = flat.filter((c) => c.node.id !== categoryId && !descendants.has(c.node.id));

  const save = () => {
    const parent = v.parentId === TOP ? taxonomy.id : v.parentId;
    let change: Change;
    if (isNew) {
      change = {
        op: 'category.create',
        input: { taxonomyId: taxonomy.id, parentId: v.parentId === TOP ? undefined : v.parentId, name: v.name.trim(), color: v.color, note: v.note.trim() || undefined, weight: weight ?? undefined },
      };
    } else {
      const c = draft.changed;
      const input: Record<string, unknown> = { taxonomyId: taxonomy.id, id: categoryId };
      if (c.name !== undefined) input.name = v.name.trim();
      if (c.color !== undefined) input.color = v.color;
      if (c.note !== undefined) input.note = v.note.trim();
      if (c.weight !== undefined && weight !== null) input.weight = weight;
      if (c.parentId !== undefined) input.parentId = parent;
      change = { op: 'category.update', input };
    }
    mutation.mutate([change], {
      onSuccess: (res) => {
        draft.reset();
        const id = isNew ? res.results[0]?.uuid : categoryId;
        if (id) onSaved(id);
      },
    });
  };

  return (
    <>
      <EditorPane
        formId="category-editor"
        title={isNew ? t('data.taxonomies.newCategory') : v.name || (node?.name ?? '')}
        isNew={isNew}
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
          {(f) => <Input {...f} autoFocus={isNew} value={v.name} maxLength={200} onChange={(e) => draft.set('name', e.target.value)} />}
        </FormField>
        <div className="grid gap-4 grid-cols-[auto_1fr]">
          <FormField label={t('data.taxonomies.color')}>
            {(f) => (
              <Input
                {...f}
                type="color"
                value={v.color}
                onChange={(e) => draft.set('color', e.target.value)}
                className="w-14 p-1 cursor-pointer"
              />
            )}
          </FormField>
          <NumberField label={t('data.taxonomies.weight')} value={v.weight} onChange={(next) => draft.set('weight', next)} />
        </div>
        <FormField label={t('data.taxonomies.parent')}>
          {(f) => (
            <Select
              value={v.parentId}
              onValueChange={(next) => {
                if (isNew) draft.set('weight', weightOnParentChange(flat, taxonomy.categories, v.parentId, next, v.weight, locale));
                draft.set('parentId', next);
              }}
            >
              <SelectTrigger {...f} className="w-full h-9 text-sm">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={TOP}>{t('data.taxonomies.topLevel')}</SelectItem>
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
      </EditorPane>
      {node && node.assignments.length > 0 && (
        // Room below the list for the phone's fixed Delete/Save bar (#519).
        <PageSection
          detached
          title={t('data.taxonomies.assigned')}
          aside={String(node.assignments.length)}
          className="mb-[calc(3.5rem+env(safe-area-inset-bottom))] md:mb-0"
        >
          <PagedList
            rows={node.assignments}
            rowType="display"
            getRowKey={(a) => a.uuid}
            compact
            columns={[
              { id: 'name', header: t('data.taxonomies.name'), fill: true, cell: (a) => <span className="truncate">{a.name}</span> },
              { id: 'weight', header: t('data.taxonomies.share'), align: 'right', cellClassName: 'tabular-nums', cell: (a) => `${toPercent(a.weight, locale)} %` },
            ]}
          />
        </PageSection>
      )}
      <ConfirmDelete
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={t('data.accounts.deleteTitle', { name: node?.name ?? '' })}
        text={t('data.taxonomies.deleteCategoryText')}
        busy={mutation.isPending}
        onConfirm={() =>
          mutation.mutate([{ op: 'category.delete', input: { taxonomyId: taxonomy.id, id: categoryId } }], {
            onSuccess: () => {
              draft.reset();
              onDeleted();
            },
            onSettled: () => setConfirmDelete(false),
          })
        }
      />
    </>
  );
}

function ConfirmDelete({
  open,
  onOpenChange,
  title,
  text,
  busy,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  text: string;
  busy: boolean;
  onConfirm: () => void;
}) {
  const { t } = useTranslation();
  return (
    <ModalDialog
      open={open}
      onOpenChange={onOpenChange}
      size="sm"
      title={title}
      description={text}
      footer={
        <>
          <DialogClose asChild>
            <Button variant="secondary">{t('data.cancel')}</Button>
          </DialogClose>
          <Button busy={busy} onClick={onConfirm} className="bg-negative text-white">
            {t('data.delete')}
          </Button>
        </>
      }
    >
      {null}
    </ModalDialog>
  );
}
