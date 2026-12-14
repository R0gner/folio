import { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Download, FolderOpen, Plus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { PortfolioFileSummary } from '@/api/types';
import { EditorPane, FieldRow, MaskLayout } from '@/components/maintenance/MaskLayout';
import { Page, PageSection } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { DropZone } from '@/components/ui/DropZone';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { PagedList } from '@/components/ui/PagedList';
import { MutationError } from '@/components/ui/QueryState';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/Select';
import { useDraft } from '@/hooks/useDraft';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useAddPortfolioFileMutation, useDataChangesMutation, useWriteLockReason } from '@/hooks/useQueries';
import { currencyOptions } from '@/lib/currencies';
import { asIsoDate } from '@/lib/dates';
import { formatDate } from '@/lib/format';
import { dataFilePath } from '@/lib/routes';

const NEW = 'new';

/**
 * Portfolio files in Folio's data folder: details, open, download, base currency of an empty file, and a new
 * file (empty or imported from Portfolio Performance). No view lists files, so the mask sits in Manage.
 */
export function DataFilesPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { target } = useParams<{ target: string }>();
  const { files } = usePortfolio();
  const writeLock = useWriteLockReason();
  const open = (next?: string) => navigate(dataFilePath(next), { replace: Boolean(target) });
  const file = files.find((f) => f.id === target);

  return (
    <Page>
      <PageHeader
        title={t('data.files.title')}
        actionsLayout="inline"
        actions={
          <Button variant="secondary" size="sm" onClick={() => open(NEW)} disabled={Boolean(writeLock)} title={writeLock}>
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            {t('data.files.new')}
          </Button>
        }
        className={target ? 'hidden lg:flex' : undefined}
      />
      <MaskLayout
        selected={Boolean(target)}
        emptyHint={t('data.files.selectHint')}
        list={<FileList files={files} selected={target} onSelect={open} />}
        editor={
          target === NEW ? (
            <NewFile onCreated={(id) => navigate(dataFilePath(id), { replace: true })} onCancel={() => open()} />
          ) : file ? (
            <FileEditor key={file.id} file={file} />
          ) : (
            target && <MutationError mutation={{ isError: true, error: new Error(t('data.files.notFound')) }} />
          )
        }
      />
    </Page>
  );
}

function FileList({ files, selected, onSelect }: { files: readonly PortfolioFileSummary[]; selected?: string; onSelect: (id: string) => void }) {
  const { t } = useTranslation();
  const { selectedFileId, locale } = usePortfolio();
  const rows = useMemo(() => [...files].sort((a, b) => a.name.localeCompare(b.name, locale)), [files, locale]);
  return (
    <PagedList
      rows={rows}
      rowType="object"
      getRowKey={(f) => f.id}
      onRowClick={(f) => onSelect(f.id)}
      getRowAriaLabel={(f) => `${f.name} ${f.baseCurrency}`}
      getRowClassName={(f) => (f.id === selected ? 'bg-accent/10' : undefined)}
      emptyTitle={t('data.files.none')}
      columns={[
        {
          id: 'name',
          header: t('data.files.name'),
          fill: true,
          cell: (f) => (
            <>
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="font-medium text-fg truncate">{f.name}</span>
                {f.id === selectedFileId && <Badge className="shrink-0">{t('data.files.current')}</Badge>}
              </div>
              <div className="text-[11px] text-fg-muted truncate">
                {[f.baseCurrency, t('data.files.bookings', { count: f.transactionsCount })].join(' · ')}
              </div>
            </>
          ),
        },
      ]}
    />
  );
}

function FileEditor({ file }: { file: PortfolioFileSummary }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { selectedFileId, setSelectedFileId, locale } = usePortfolio();
  const mutation = useDataChangesMutation(file.id);
  const writeLock = useWriteLockReason();
  const stored = useMemo(() => ({ baseCurrency: file.baseCurrency }), [file.baseCurrency]);
  const draft = useDraft(`folio.draft.${file.id}.file`, stored);
  const empty = file.transactionsCount === 0;
  const currencies = useMemo(() => currencyOptions([file.baseCurrency]), [file.baseCurrency]);
  const facts: [string, string][] = [
    [t('data.files.securities'), String(file.securitiesCount)],
    [t('data.files.accounts'), String(file.accountsCount)],
    [t('data.files.depots'), String(file.portfoliosCount)],
    [t('data.files.bookingsLabel'), String(file.transactionsCount)],
    [t('data.files.modified'), formatDate(asIsoDate(file.lastModified.slice(0, 10)), locale)],
  ];

  return (
    <EditorPane
      formId="file-editor"
      title={file.name}
      subtitle={file.encrypted ? <Badge className="mt-1 w-fit">{t('data.files.encrypted')}</Badge> : undefined}
      onSubmit={() =>
        mutation.mutate([{ op: 'file.update', input: { baseCurrency: draft.values.baseCurrency } }], { onSuccess: () => draft.reset() })
      }
      dirty={draft.dirty}
      isNew={false}
      saving={mutation.isPending}
      onDiscard={() => {
        draft.reset();
        mutation.reset();
      }}
      mutation={mutation}
      extraActions={
        <>
          <Button type="button" variant="ghost" size="sm" asChild>
            <a href={`/api/v1/files/${encodeURIComponent(file.id)}/download`} download>
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              {t('data.files.download')}
            </a>
          </Button>
          {file.id !== selectedFileId && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setSelectedFileId(file.id);
                navigate('/');
              }}
            >
              <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
              {t('data.files.open')}
            </Button>
          )}
        </>
      }
    >
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
        {facts.map(([label, value]) => (
          <div key={label} className="flex justify-between gap-2 border-b border-border/60 py-1.5">
            <dt className="text-fg-muted">{label}</dt>
            <dd className="tabular-nums text-fg">{value}</dd>
          </div>
        ))}
      </dl>
      <FormField label={t('data.files.baseCurrency')} hint={empty ? undefined : t('data.files.baseCurrencyLocked')}>
        {(f) => (
          <Select value={draft.values.baseCurrency} onValueChange={(next) => draft.set('baseCurrency', next)} disabled={!empty || Boolean(writeLock)}>
            <SelectTrigger {...f} className="w-full h-9 text-sm">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {currencies.map((c) => (
                <SelectItem key={c} value={c}>
                  {c}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </FormField>
    </EditorPane>
  );
}

function NewFile({ onCreated, onCancel }: { onCreated: (id: string) => void; onCancel: () => void }) {
  const { t } = useTranslation();
  const writeLock = useWriteLockReason();
  const create = useAddPortfolioFileMutation();
  const importFile = useAddPortfolioFileMutation();
  const [name, setName] = useState('');
  const [baseCurrency, setBaseCurrency] = useState('EUR');
  const [depotName, setDepotName] = useState(() => t('welcome.defaultDepot'));
  const [accountName, setAccountName] = useState(() => t('welcome.defaultAccount'));
  const currencies = useMemo(() => currencyOptions([baseCurrency]), [baseCurrency]);

  return (
    <div className="space-y-0 md:space-y-5">
      {/* Read-only: no import; the create form below shows the read-only notice (#508). */}
      {!writeLock && (
        <PageSection detached title={t('data.files.importTitle')} className="pb-3.5 md:pb-5">
          <div className="px-3.5 md:px-5 space-y-3">
            <DropZone
              accept=".portfolio,.xml"
              onFiles={(files) => importFile.mutate(files[0], { onSuccess: (f) => onCreated(f.id) })}
              title={t('welcome.importTitle')}
              hint={t('welcome.importHint')}
              buttonLabel={t('welcome.choose')}
              busy={importFile.isPending}
            />
            <MutationError mutation={importFile} />
          </div>
        </PageSection>
      )}
      <EditorPane
        formId="file-new"
        title={t('data.files.createTitle')}
        isNew
        dirty
        saving={create.isPending}
        canSave={Boolean(name.trim())}
        mutation={create}
        onDiscard={onCancel}
        onSubmit={() => create.mutate({ name, baseCurrency, depotName, accountName }, { onSuccess: (f) => onCreated(f.id) })}
      >
        <FieldRow>
          <FormField label={t('data.files.name')}>
            {(f) => <Input {...f} autoFocus value={name} maxLength={200} onChange={(e) => setName(e.target.value)} />}
          </FormField>
          <FormField label={t('data.files.baseCurrency')}>
            {(f) => (
              <Select value={baseCurrency} onValueChange={setBaseCurrency}>
                <SelectTrigger {...f} className="w-full h-9 text-sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {currencies.map((c) => (
                    <SelectItem key={c} value={c}>
                      {c}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </FormField>
        </FieldRow>
        <FieldRow>
          <FormField label={t('welcome.depot')} hint={t('welcome.optional')}>
            {(f) => <Input {...f} value={depotName} onChange={(e) => setDepotName(e.target.value)} />}
          </FormField>
          <FormField label={t('welcome.account')} hint={t('welcome.optional')}>
            {(f) => <Input {...f} value={accountName} onChange={(e) => setAccountName(e.target.value)} />}
          </FormField>
        </FieldRow>
      </EditorPane>
    </div>
  );
}
