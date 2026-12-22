import { useMemo } from 'react';
import { Plus, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import type { StructureTaxonomy } from '@/api/types';
import { DraftConflict } from '@/components/maintenance/DraftConflict';
import { PageSection } from '@/components/layout/Page';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { EmptyState, ListSkeleton, MutationError, QueryState } from '@/components/ui/QueryState';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/Select';
import { Notice } from '@/components/ui/Notice';
import { useDraft } from '@/hooks/useDraft';
import { useGuardedSave } from '@/hooks/useGuardedSave';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useDataChangesMutation, useTaxonomyStructureQuery, useWriteLockReason } from '@/hooks/useQueries';
import { numberProblem, parseNumber } from '@/lib/numberInput';
import { dataTaxonomyPath } from '@/lib/routes';
import { flattenCategories, fromPercent, toPercent } from '@/lib/taxonomyForm';

interface Row {
  categoryId: string;
  weight: string;
}

/**
 * Classification of one security or cash account: per taxonomy its categories with their shares (PP's
 * "Klassifizierung" tab in the security dialog). Saving replaces the vehicle's assignments in that
 * taxonomy (taxonomy.assign); shares add up to at most 100 %.
 */
export function ClassificationTab({ uuid }: { uuid: string }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const structure = useTaxonomyStructureQuery();
  const writeLock = useWriteLockReason();
  return (
    <QueryState query={structure} loading={<ListSkeleton className="p-3.5" rows={4} />}>
      {(data) => (
        <div className="space-y-0 md:space-y-5">
          {writeLock && <Notice className="mt-3 md:mt-0">{writeLock}</Notice>}
          {data.taxonomies.length === 0 && (
            <EmptyState
              title={t('data.taxonomies.none')}
              description={t('data.taxonomies.noneHint')}
              action={
                <Button type="button" variant="secondary" size="sm" onClick={() => navigate(dataTaxonomyPath())}>
                  {t('data.taxonomies.title')}
                </Button>
              }
            />
          )}
          {data.taxonomies.map((taxonomy) => (
            <TaxonomyAssignment key={taxonomy.id} taxonomy={taxonomy} uuid={uuid} />
          ))}
        </div>
      )}
    </QueryState>
  );
}

function TaxonomyAssignment({ taxonomy, uuid }: { taxonomy: StructureTaxonomy; uuid: string }) {
  const { locale } = usePortfolio();
  const flat = useMemo(() => flattenCategories(taxonomy.categories), [taxonomy.categories]);
  const initial = useMemo<Row[]>(
    () =>
      flat.flatMap((c) =>
        c.node.assignments.filter((a) => a.uuid === uuid).map((a) => ({ categoryId: c.node.id, weight: toPercent(a.weight, locale) })),
      ),
    [flat, uuid, locale],
  );
  return <AssignmentForm taxonomy={taxonomy} uuid={uuid} flat={flat} initial={initial} />;
}

function AssignmentForm({
  taxonomy,
  uuid,
  flat,
  initial,
}: {
  taxonomy: StructureTaxonomy;
  uuid: string;
  flat: ReturnType<typeof flattenCategories>;
  initial: Row[];
}) {
  const { t } = useTranslation();
  const { locale, language, selectedFileId } = usePortfolio();
  const mutation = useDataChangesMutation();
  const writeLock = useWriteLockReason();
  // Unsaved shares survive tab and security switches and reloads like every mask draft (#522).
  const stored = useMemo(() => ({ rows: JSON.stringify(initial) }), [initial]);
  const draftPrefix = `folio.draft.${selectedFileId}.assign.${taxonomy.id}.${uuid}.`;
  const draft = useDraft(`${draftPrefix}${language}`, stored, { clearPrefix: draftPrefix });
  const rows = JSON.parse(draft.values.rows) as Row[];
  const setRows = (next: Row[] | ((rs: Row[]) => Row[])) => draft.set('rows', JSON.stringify(typeof next === 'function' ? next(rows) : next));
  const weights = rows.map((r) => fromPercent(r.weight, locale));
  const sum = weights.reduce<number>((s, w) => s + (w ?? 0), 0);
  const valid =
    rows.every((r, i) => r.categoryId && weights[i] !== null && (weights[i] ?? 0) > 0) &&
    new Set(rows.map((r) => r.categoryId)).size === rows.length &&
    sum <= 10000;
  const problem = rows.map((r) => numberProblem(r.weight, locale)).find(Boolean);
  const over = sum > 10000 || rows.some((r) => (parseNumber(r.weight, locale) ?? 0) > 100);
  const dirty = draft.dirty;
  const update = (i: number, patch: Partial<Row>) => setRows((rs) => rs.map((r, k) => (k === i ? { ...r, ...patch } : r)));
  const save = () =>
    draft.save(mutation, [
      {
        op: 'taxonomy.assign',
        input: {
          taxonomyId: taxonomy.id,
          assignments: [{ uuid, categories: rows.map((r, i) => ({ categoryId: r.categoryId, weight: weights[i] ?? 10000 })) }],
        },
      },
    ]);
  const guarded = useGuardedSave(draft, save);
  const saving = mutation.isPending || guarded.checking;
  const free = Math.max(0, 10000 - sum);

  return (
    <PageSection detached title={taxonomy.name} aside={rows.length > 0 && !weights.includes(null) ? `${toPercent(sum, locale)} %` : undefined}>
      <div className="px-3.5 pb-3 md:px-5 space-y-2">
        {rows.length === 0 && <p className="text-sm text-fg-muted py-1">{t('data.taxonomies.unassigned')}</p>}
        {rows.map((r, i) => (
          <div key={i} className="flex items-center gap-2">
            <Select value={r.categoryId} onValueChange={(next) => update(i, { categoryId: next })} disabled={Boolean(writeLock)}>
              <SelectTrigger aria-label={t('data.taxonomies.category')} className="flex-1 min-w-0">
                <SelectValue placeholder={t('data.taxonomies.category')} />
              </SelectTrigger>
              <SelectContent>
                {flat.map((c) => (
                  <SelectItem key={c.node.id} value={c.node.id}>
                    {c.path}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Input
              aria-label={t('data.taxonomies.share')}
              inputMode="decimal"
              autoComplete="off"
              value={r.weight}
              disabled={Boolean(writeLock)}
              onChange={(e) => update(i, { weight: e.target.value })}
              className="w-20 tabular-nums text-right"
            />
            <span className="text-sm text-fg-muted" aria-hidden="true">
              %
            </span>
            {!writeLock && (
              <Button
                variant="ghost"
                size="iconSm"
                aria-label={t('data.delete')}
                onClick={() => setRows((rs) => rs.filter((_, k) => k !== i))}
                className="text-fg-muted"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </Button>
            )}
          </div>
        ))}
        {!writeLock && (
          <div className="flex items-center gap-2 pt-1">
            <Button
              variant="ghost"
              size="sm"
              disabled={flat.length === 0}
              onClick={() => setRows((rs) => [...rs, { categoryId: '', weight: toPercent(free, locale) }])}
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              {t('data.taxonomies.addAssignment')}
            </Button>
            <span className="flex-1" />
            {dirty && (
              <>
                <Button variant="secondary" size="sm" disabled={saving} onClick={() => draft.reset()}>
                  {t('data.discard')}
                </Button>
                <Button
                  size="sm"
                  busy={saving}
                  disabled={!valid}
                  onClick={guarded.save}
                >
                  {t('data.save')}
                </Button>
              </>
            )}
          </div>
        )}
        {problem && <p className="text-xs text-negative">{t(`data.numberProblems.${problem}`)}</p>}
        {over && <p className="text-xs text-negative">{t('data.taxonomies.overAllocated')}</p>}
        {weights.some((w) => w === 0) && <p className="text-xs text-fg-muted">{t('data.taxonomies.zeroShare')}</p>}
        {!writeLock && <DraftConflict guard={draft} saving={saving} canSave={valid} onSaveAnyway={save} />}
        <MutationError mutation={mutation} />
      </div>
    </PageSection>
  );
}
