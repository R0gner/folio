import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import type { StructureTaxonomy } from '@/api/types';
import { Page, PageSection } from '@/components/layout/Page';
import { EditorPane } from '@/components/maintenance/MaskLayout';
import { Badge, type BadgeProps } from '@/components/ui/Badge';
import { DropZone } from '@/components/ui/DropZone';
import { FormField } from '@/components/ui/FormField';
import { Notice } from '@/components/ui/Notice';
import { PagedList } from '@/components/ui/PagedList';
import { ListSkeleton, MutationError, QueryState } from '@/components/ui/QueryState';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/Select';
import { Switch } from '@/components/ui/Switch';
import { useBack } from '@/hooks/useAppNavigation';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useChangesPreviewQuery, useDataChangesMutation, useTaxonomyStructureQuery } from '@/hooks/useQueries';
import { valueLine } from '@/lib/auditText';
import { dataTaxonomyPath } from '@/lib/routes';
import { toPercent } from '@/lib/taxonomyForm';
import {
  AS_NEW,
  importChanges,
  newNames,
  readTaxonomyFile,
  SKIP,
  type ImportedChange,
  type ImportedTaxonomy,
  type ImportEntry,
  type ImportNote,
} from '@/lib/taxonomyImport';

/** Imports classifications from a JSON file of PP desktop or Folio, after showing what would change. */
export function ImportTaxonomyPage() {
  const structure = useTaxonomyStructureQuery();
  return (
    <Page>
      <QueryState query={structure} loading={<ListSkeleton className="p-3.5" rows={4} />}>
        {(data) => <ImportForm taxonomies={data.taxonomies} />}
      </QueryState>
    </Page>
  );
}

function ImportForm({ taxonomies }: { taxonomies: readonly StructureTaxonomy[] }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const back = useBack();
  const mutation = useDataChangesMutation();
  const [entries, setEntries] = useState<ImportEntry[]>([]);
  const [refused, setRefused] = useState<string | null>(null);
  const [options, setOptions] = useState({ keepNames: false, deleteMissing: false });

  const names = useMemo(() => newNames(entries, taxonomies, t('data.taxonomies.new')), [entries, taxonomies, t]);
  const changes = useMemo(() => importChanges(entries, names, options), [entries, names, options]);
  const preview = useChangesPreviewQuery(changes);
  const results = preview.data?.results ?? [];
  const ready = !preview.isFetching && results.some((r) => r.changed);
  const intoExisting = entries.some((e) => e.target !== AS_NEW && e.target !== SKIP);

  const read = async (file: File) => {
    const next = readTaxonomyFile(await file.text(), taxonomies);
    mutation.reset();
    setRefused(next ? null : file.name);
    setEntries(next ?? []);
  };
  const setTarget = (index: number, target: string) =>
    setEntries(entries.map((entry, i) => (i === index ? { ...entry, target } : entry)));

  return (
    <EditorPane
      formId="taxonomy-import"
      variant="detail"
      title={t('data.taxonomies.import.title')}
      isNew
      draft={null}
      dirty={entries.length > 0}
      saving={mutation.isPending}
      canSave={ready}
      submitLabel={t('data.taxonomies.import.submit')}
      mutation={mutation}
      onDiscard={back}
      onSubmit={() =>
        mutation.mutate(changes, {
          onSuccess: (res) =>
            navigate(dataTaxonomyPath(res.results.length === 1 ? (res.results[0].uuid ?? undefined) : undefined), { replace: true }),
        })
      }
    >
      <DropZone
        accept=".json,application/json"
        onFiles={([file]) => void read(file)}
        title={t('data.taxonomies.import.drop')}
        hint={t('data.taxonomies.import.dropHint')}
        buttonLabel={t('welcome.choose')}
      />
      {refused && <MutationError title={t('data.taxonomies.import.unreadable')} mutation={{ isError: true, error: new Error(`${refused}: ${t('errors.taxonomy-file-invalid')}`) }} />}

      {entries.map((entry, i) => (
        <FormField key={i} label={t('data.taxonomies.import.target', { name: entry.name || t('data.taxonomies.new') })}>
          {(f) => (
            <Select value={entry.target} onValueChange={(target) => setTarget(i, target)}>
              <SelectTrigger {...f} className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={AS_NEW}>{t('data.taxonomies.import.asNew', { name: names[i] })}</SelectItem>
                {taxonomies.map((x) => (
                  <SelectItem key={x.id} value={x.id}>
                    {t('data.taxonomies.import.into', { name: x.name })}
                  </SelectItem>
                ))}
                {entries.length > 1 && <SelectItem value={SKIP}>{t('data.taxonomies.import.skip')}</SelectItem>}
              </SelectContent>
            </Select>
          )}
        </FormField>
      ))}

      {intoExisting && (
        <div className="space-y-3">
          <Switch
            checked={options.deleteMissing}
            onCheckedChange={(deleteMissing) => setOptions({ ...options, deleteMissing })}
            label={t('data.taxonomies.import.deleteMissing')}
            className="w-full justify-between text-sm text-fg"
          />
          <Switch
            checked={options.keepNames}
            onCheckedChange={(keepNames) => setOptions({ ...options, keepNames })}
            label={t('data.taxonomies.import.keepNames')}
            className="w-full justify-between text-sm text-fg"
          />
        </div>
      )}

      {changes.length > 0 && (
        <QueryState query={preview} loading={<ListSkeleton rows={4} />}>
          {(data) => (
            <div className="space-y-5" aria-busy={preview.isFetching}>
              {data.results.map((r) => (
                <Preview key={r.index} imported={r.result as ImportedTaxonomy} />
              ))}
              <p className="text-xs text-fg-muted">{t('data.taxonomies.import.notInFile')}</p>
            </div>
          )}
        </QueryState>
      )}
    </EditorPane>
  );
}

const ACTION_BADGE: Record<ImportedChange['action'], BadgeProps['variant']> = {
  CREATE: 'positive',
  UPDATE: 'accent',
  DELETE: 'negative',
  REORDER: 'accent',
};

/** What the import does to one classification. */
function Preview({ imported }: { imported: ImportedTaxonomy }) {
  const { t } = useTranslation();
  const { locale } = usePortfolio();
  const { changes, notes } = imported;
  const count = (kind: ImportedChange['kind']) => changes.filter((c) => c.kind === kind && c.action !== 'REORDER').length;
  const badge = (c: ImportedChange) => (
    <Badge variant={ACTION_BADGE[c.action]}>{t(`data.taxonomies.import.actions.${c.action}`)}</Badge>
  );
  const text = (c: ImportedChange) => (
    <>
      <div className="font-medium text-fg break-words">
        {c.vehicle ?? (c.action === 'REORDER' ? t('data.taxonomies.import.order') : c.path)}
      </div>
      {c.vehicle && <div className="text-xs text-fg-muted break-words">{c.path}</div>}
      {c.values.map((v) => (
        <div key={v.field} className="text-xs text-fg-muted break-words">
          {valueLine(v, t, locale)}
        </div>
      ))}
    </>
  );
  const share = (c: ImportedChange) =>
    [c.weightBefore, c.weight].flatMap((w) => (w === null ? [] : [`${toPercent(w, locale)} %`])).join(' → ');
  return (
    <PageSection className="overflow-hidden rounded-xl border border-border" aria-label={imported.name}>
      <div className="space-y-2 px-3.5 py-3">
        <h2 className="text-sm font-semibold text-fg break-words">{imported.name}</h2>
        <p className="text-xs text-fg-muted">
          {changes.length === 0 && !imported.created
            ? t('data.taxonomies.import.nothing')
            : [
                t('data.taxonomies.import.categories', { count: count('CATEGORY') }),
                t('data.taxonomies.import.assignments', { count: count('ASSIGNMENT') }),
              ].join(' · ')}
        </p>
        {notes.length > 0 && (
          <Notice tone="warning">
            <ul className="space-y-1">
              {notes.map((note, i) => (
                <li key={i}>{noteText(note, t)}</li>
              ))}
            </ul>
          </Notice>
        )}
      </div>
      <PagedList
        rowType="display"
        borderedTop
        rows={changes}
        getRowKey={(c) => String(changes.indexOf(c))}
        columns={[
          { id: 'action', header: t('data.taxonomies.import.change'), cell: badge },
          { id: 'what', header: t('data.taxonomies.import.what'), fill: true, cell: text },
          {
            id: 'share',
            header: t('data.taxonomies.share'),
            align: 'right',
            cellClassName: 'tabular-nums whitespace-nowrap',
            cell: share,
          },
        ]}
        renderMobileRow={(c) => ({
          main: text(c),
          aside: (
            <div className="space-y-1">
              {badge(c)}
              <div className="text-xs text-fg-muted tabular-nums whitespace-nowrap">{share(c)}</div>
            </div>
          ),
        })}
      />
    </PageSection>
  );
}

function noteText(note: ImportNote, t: TFunction): string {
  return t(`data.taxonomies.import.notes.${note.code}`, { ...note.params, defaultValue: note.message });
}
