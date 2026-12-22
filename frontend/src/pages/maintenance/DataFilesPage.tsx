import { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowRightLeft, Check, Download, FileText, Info, Lock } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { LockedPortfolioFile, PortfolioFileSummary } from '@/api/types';
import { FileUnlockForm, PortfolioFileImport } from '@/components/domain/FileUnlock';
import { EditorPane, FieldRow, MaskLayout } from '@/components/maintenance/MaskLayout';
import { Page, PageSection } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { BottomSheet } from '@/components/ui/Dialog';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Notice } from '@/components/ui/Notice';
import { PagedList } from '@/components/ui/PagedList';
import { MutationError } from '@/components/ui/QueryState';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/Select';
import { Snackbar } from '@/components/ui/Snackbar';
import { Switch } from '@/components/ui/Switch';
import { FabSpacer, PrimaryAction } from '@/components/ui/Fab';
import { useOpenSection } from '@/hooks/useAppNavigation';
import { useDraft } from '@/hooks/useDraft';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import {
  useAddPortfolioFileMutation,
  useDataChangesMutation,
  useDeletePortfolioFileMutation,
  useFileBackupsQuery,
  useLockedFiles,
  useWriteLockReason,
} from '@/hooks/useQueries';
import { FROM_DESKTOP } from '@/lib/breakpoints';
import { currencyOptions } from '@/lib/currencies';
import { asIsoDate } from '@/lib/dates';
import { formatDate } from '@/lib/format';
import { dataFilePath } from '@/lib/routes';

const NEW = 'new';

/**
 * Portfolio files in Folio's data folder: details, switch active file, download, base currency of an empty
 * file, proportional safe deletion, and creating/importing a new file. No view lists files, so the mask sits in Manage.
 */
export function DataFilesPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { target } = useParams<{ target: string }>();
  const { files } = usePortfolio();
  const writeLock = useWriteLockReason();
  const isSplit = useMediaQuery(FROM_DESKTOP);
  const [toast, setToast] = useState<string | null>(null);
  const open = (next?: string) => navigate(dataFilePath(next), { replace: isSplit || Boolean(target) });
  const locked = useLockedFiles();
  const file = files.find((f) => f.id === target);
  const lockedFile = locked.find((f) => f.id === target);

  return (
    <Page>
      <MaskLayout
        header={
          <PageHeader
            title={t('data.files.title')}
            actionsLayout="inline"
            actionsHiddenOnMobile
            actions={
              <PrimaryAction
                label={t('data.files.new')}
                onClick={() => open(NEW)}
                disabled={Boolean(writeLock)}
                title={writeLock}
                fab={!target}
              />
            }
          />
        }
        selected={Boolean(target)}
        emptyHint={t('data.files.selectHint')}
        list={<FileList files={files} locked={locked} selected={target} onSelect={open} />}
        editor={
          target === NEW ? (
            <NewFile onCreated={(id) => navigate(dataFilePath(id), { replace: true })} onCancel={() => open()} />
          ) : file ? (
            <FileEditor
              key={file.id}
              file={file}
              onDeleted={(deletedName, remainingCount, nextActiveName) => {
                if (remainingCount === 0) {
                  navigate('/', { replace: true });
                  return;
                }
                setToast(
                  nextActiveName
                    ? t('data.files.deletedActiveToast', { name: deletedName, next: nextActiveName })
                    : t('data.files.deletedToast', { name: deletedName }),
                );
                navigate(dataFilePath(), { replace: true });
              }}
            />
          ) : lockedFile ? (
            <PageSection key={lockedFile.id} detached title={lockedFile.name} className="pb-3.5 md:pb-5">
              <div className="px-3.5 md:px-5 max-w-md">
                <FileUnlockForm file={lockedFile} />
              </div>
            </PageSection>
          ) : (
            target && <MutationError mutation={{ isError: true, error: new Error(t('data.files.notFound')) }} />
          )
        }
      />
      {!target && <FabSpacer />}
      <Snackbar message={toast} onTimeout={() => setToast(null)} />
    </Page>
  );
}

function FileList({
  files,
  locked,
  selected,
  onSelect,
}: {
  files: readonly PortfolioFileSummary[];
  locked: readonly LockedPortfolioFile[];
  selected?: string;
  onSelect: (id: string) => void;
}) {
  const { t } = useTranslation();
  const { selectedFileId, locale } = usePortfolio();
  const rows = useMemo<(PortfolioFileSummary | LockedPortfolioFile)[]>(
    () => [...files, ...locked].sort((a, b) => a.name.localeCompare(b.name, locale)),
    [files, locked, locale],
  );
  return (
    <PagedList
      rows={rows}
      rowType="object"
      getRowKey={(f) => f.id}
      getRowHref={(f) => dataFilePath(f.id)}
      onRowClick={(f) => onSelect(f.id)}
      getRowAriaLabel={(f) => `${f.name} ${'baseCurrency' in f ? f.baseCurrency : t('fileUnlock.locked')}`}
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
                {!('baseCurrency' in f) && <Lock className="h-3.5 w-3.5 shrink-0 text-fg-muted" aria-hidden="true" />}
                <span className="font-medium text-fg truncate">{f.name}</span>
                {f.id === selectedFileId && (
                  <Badge
                    variant="accent"
                    className={f.id === selected ? 'shrink-0 bg-surface border border-accent/40' : 'shrink-0'}
                  >
                    {t('data.files.active')}
                  </Badge>
                )}
              </div>
              <div className="text-[11px] text-fg-muted truncate tabular-nums">
                {'baseCurrency' in f
                  ? [f.baseCurrency, t('data.files.bookings', { count: f.transactionsCount })].join(' · ')
                  : t('fileUnlock.locked')}
              </div>
            </>
          ),
        },
      ]}
    />
  );
}

function FileEditor({
  file,
  onDeleted,
}: {
  file: PortfolioFileSummary;
  onDeleted: (deletedName: string, remainingCount: number, nextActiveName: string | null) => void;
}) {
  const { t } = useTranslation();
  const openSection = useOpenSection();
  const { selectedFileId, setSelectedFileId, locale } = usePortfolio();
  const mutation = useDataChangesMutation(file.id);
  const backupsQuery = useFileBackupsQuery(file.id);
  const writeLock = useWriteLockReason();
  const [deleteOpen, setDeleteOpen] = useState(false);

  const stored = useMemo(() => ({ baseCurrency: file.baseCurrency }), [file.baseCurrency]);
  const draft = useDraft(`folio.draft.${file.id}.file`, stored);
  const hasNoBookings = file.transactionsCount === 0;
  const isActive = file.id === selectedFileId;
  const currencies = useMemo(() => currencyOptions([file.baseCurrency]), [file.baseCurrency]);

  const snapshotsCount = backupsQuery.data?.backups.length ?? 0;
  const dailyBackupsCount = backupsQuery.data?.dailyBackupsCount ?? 0;
  const totalBackupsCount = snapshotsCount + dailyBackupsCount;
  const hasCustomRules = backupsQuery.data?.hasCustomAccountingRules ?? false;
  const modifiedDate = formatDate(asIsoDate(file.lastModified.slice(0, 10)), locale);
  const downloadHref = `/api/v1/files/${encodeURIComponent(file.id)}/download`;

  const facts: [string, string][] = [
    [t('data.files.securities'), String(file.securitiesCount)],
    [t('data.files.accounts'), String(file.accountsCount)],
    [t('data.files.depots'), String(file.portfoliosCount)],
    [t('data.files.bookingsLabel'), String(file.transactionsCount)],
    [t('data.files.backupsLabel'), backupsQuery.isSuccess ? String(totalBackupsCount) : '–'],
    [t('data.files.modified'), modifiedDate],
  ];

  const subtitleParts: string[] = [];
  if (!isActive) subtitleParts.push(t('data.files.inactive'));
  if (file.transactionsCount === 0 && file.securitiesCount === 0) subtitleParts.push(t('data.files.emptyFile'));
  subtitleParts.push(`${t('data.files.modified')} ${modifiedDate}`);

  return (
    <>
      <EditorPane
        formId="file-editor"
        title={file.name}
        subtitle={
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            {isActive && <Badge variant="accent">{t('data.files.active')}</Badge>}
            {file.encrypted && <Badge>{t('data.files.encrypted')}</Badge>}
            <span className="text-xs text-fg-muted tabular-nums">{subtitleParts.join(' · ')}</span>
          </div>
        }
        headerActions={
          <>
            {!isActive && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => {
                  setSelectedFileId(file.id);
                  openSection('/');
                }}
              >
                <ArrowRightLeft className="h-3.5 w-3.5" aria-hidden="true" />
                {t('data.files.switchTo')}
              </Button>
            )}
            <Button type="button" variant="secondary" size="sm" asChild>
              <a href={downloadHref} download>
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                {t('data.files.download')}
              </a>
            </Button>
          </>
        }
        onSubmit={() =>
          draft.save(mutation, [{ op: 'file.update', input: { baseCurrency: draft.values.baseCurrency } }])
        }
        draft={draft}
        fileId={file.id}
        dirty={draft.dirty}
        isNew={false}
        saving={mutation.isPending}
        onDiscard={() => {
          draft.reset();
          mutation.reset();
        }}
        onDelete={() => setDeleteOpen(true)}
        mutation={mutation}
      >
        <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
          {facts.map(([label, value]) => (
            <div key={label} className="flex justify-between gap-2 border-b border-border/60 py-1.5">
              <dt className="text-fg-muted">{label}</dt>
              <dd className="tabular-nums text-fg">{value}</dd>
            </div>
          ))}
        </dl>
        <FormField label={t('data.files.baseCurrency')} hint={hasNoBookings ? undefined : t('data.files.baseCurrencyLocked')}>
          {(f) => (
            <Select
              value={draft.values.baseCurrency}
              onValueChange={(next) => draft.set('baseCurrency', next)}
              disabled={!hasNoBookings || Boolean(writeLock)}
            >
              <SelectTrigger {...f} className="w-full">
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
      <FileDeleteDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        file={file}
        isActive={isActive}
        backupsLoaded={backupsQuery.isSuccess}
        snapshotsCount={snapshotsCount}
        dailyBackupsCount={dailyBackupsCount}
        hasCustomRules={hasCustomRules}
        onDeleted={onDeleted}
      />
    </>
  );
}

function FileDeleteDialog({
  open,
  onOpenChange,
  file,
  isActive,
  backupsLoaded,
  snapshotsCount,
  dailyBackupsCount,
  hasCustomRules,
  onDeleted,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  file: PortfolioFileSummary;
  isActive: boolean;
  backupsLoaded: boolean;
  snapshotsCount: number;
  dailyBackupsCount: number;
  hasCustomRules: boolean;
  onDeleted: (deletedName: string, remainingCount: number, nextActiveName: string | null) => void;
}) {
  const { t } = useTranslation();
  const { files, selectedFileId, locale } = usePortfolio();
  const deleteMutation = useDeletePortfolioFileMutation();
  const [deleteBackups, setDeleteBackups] = useState(false);
  const [confirmName, setConfirmName] = useState('');

  const totalBackupsCount = snapshotsCount + dailyBackupsCount;
  // Fail safe to Stage 2 while backup metadata is still loading.
  const isEmpty =
    backupsLoaded &&
    file.transactionsCount === 0 &&
    file.securitiesCount === 0 &&
    totalBackupsCount === 0 &&
    !hasCustomRules;

  const nameMatches = confirmName.trim() === file.name;
  const busy = deleteMutation.isPending;
  const modifiedDate = formatDate(asIsoDate(file.lastModified.slice(0, 10)), locale);
  const downloadHref = `/api/v1/files/${encodeURIComponent(file.id)}/download`;
  const dotIdx = file.name.lastIndexOf('.');
  const fileExt = dotIdx > 0 ? file.name.slice(dotIdx) : '.portfolio';

  const handleOpenChange = (next: boolean) => {
    if (busy) return;
    if (!next) {
      setDeleteBackups(false);
      setConfirmName('');
      deleteMutation.reset();
    }
    onOpenChange(next);
  };

  const handleConfirmDelete = async (removeBackups: boolean) => {
    const wasActive = file.id === selectedFileId;
    const remaining = files
      .filter((f) => f.id !== file.id)
      .sort((a, b) => a.name.localeCompare(b.name, locale));
    const nextActive = wasActive ? (remaining[0] ?? null) : null;

    try {
      await deleteMutation.mutateAsync({
        fileId: file.id,
        deleteBackups: removeBackups,
        expectedRevision: file.revision,
      });
      setDeleteBackups(false);
      setConfirmName('');
      onOpenChange(false);
      onDeleted(file.name, remaining.length, nextActive?.name ?? null);
    } catch {
      // Error surfaced inline via deleteMutation.error in the dialog.
    }
  };

  if (isEmpty) {
    return (
      <ConfirmDialog
        open={open}
        onOpenChange={handleOpenChange}
        title={t('data.files.deleteEmptyTitle')}
        description={t('data.files.deleteEmptyDesc', { name: file.name })}
        confirmLabel={t('data.files.deleteEmptyConfirm')}
        tone="danger"
        busy={busy}
        error={deleteMutation.isError ? deleteMutation.error : undefined}
        onConfirm={() => handleConfirmDelete(false)}
      >
        <div className="space-y-3">
          <div className="rounded-lg border border-border bg-surface-subtle p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <FileText className="h-4 w-4 text-fg-muted shrink-0" aria-hidden="true" />
                <span className="font-mono text-xs font-medium text-fg truncate">{file.name}</span>
              </div>
              <Badge className="shrink-0">{t('data.files.emptyBadge')}</Badge>
            </div>
            <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
              <div>
                <dt className="text-fg-muted">{t('data.files.bookingsLabel')}</dt>
                <dd className="tabular-nums font-medium text-fg">{file.transactionsCount}</dd>
              </div>
              <div>
                <dt className="text-fg-muted">{t('data.files.securities')}</dt>
                <dd className="tabular-nums font-medium text-fg">{file.securitiesCount}</dd>
              </div>
              <div>
                <dt className="text-fg-muted">{t('data.files.accountsAndDepots')}</dt>
                <dd className="tabular-nums font-medium text-fg">
                  {[
                    t('data.files.accountsCount', { count: file.accountsCount }),
                    t('data.files.depotsCount', { count: file.portfoliosCount }),
                  ].join(' · ')}
                </dd>
              </div>
              <div>
                <dt className="text-fg-muted">{t('data.files.backupsLabel')}</dt>
                <dd className="tabular-nums font-medium text-fg">{t('data.files.backupsNone')}</dd>
              </div>
            </dl>
          </div>
          <div className="flex items-start gap-2 rounded-lg border border-border/70 bg-surface-subtle/60 px-3 py-2 text-xs text-fg-muted">
            <Info className="h-3.5 w-3.5 mt-0.5 shrink-0 text-fg-subtle" aria-hidden="true" />
            <span>{t('data.files.deleteEmptyNote')}</span>
          </div>
        </div>
      </ConfirmDialog>
    );
  }

  const backupParts: string[] = [];
  if (snapshotsCount > 0) backupParts.push(t('data.files.snapshotsShort', { count: snapshotsCount }));
  if (dailyBackupsCount > 0) backupParts.push(t('data.files.dailyShort', { count: dailyBackupsCount }));
  const backupSummary = !backupsLoaded ? '–' : backupParts.length > 0 ? backupParts.join(' · ') : t('data.files.backupsNone');
  const showBackupToggle = totalBackupsCount > 0 || hasCustomRules;

  const backupOffHintBase =
    snapshotsCount > 0 && dailyBackupsCount > 0
      ? t('data.files.deleteBackupsOffHint', { snapshots: snapshotsCount, daily: dailyBackupsCount })
      : snapshotsCount > 0
        ? t('data.files.deleteBackupsOffHintNoDaily', { snapshots: snapshotsCount })
        : dailyBackupsCount > 0
          ? t('data.files.deleteBackupsOffHintDailyOnly', { daily: dailyBackupsCount })
          : t('data.files.deleteBackupsOffHintRulesOnly');
  const backupOffHint =
    totalBackupsCount > 0 && hasCustomRules
      ? `${backupOffHintBase} ${t('data.files.deleteBackupsOffHintAlsoRules')}`
      : backupOffHintBase;

  return (
    <BottomSheet
      open={open}
      onOpenChange={handleOpenChange}
      title={t('data.files.deleteTitle')}
      footer={
        <>
          <Button type="button" variant="secondary" disabled={busy} onClick={() => handleOpenChange(false)}>
            {t('common.cancel')}
          </Button>
          <Button
            type="button"
            variant="dangerSolid"
            busy={busy}
            disabled={!nameMatches}
            onClick={() => handleConfirmDelete(deleteBackups)}
          >
            {t('data.files.deleteFinalConfirm')}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="rounded-lg border border-border bg-surface-subtle p-3.5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <FileText className="h-4 w-4 text-fg-muted shrink-0" aria-hidden="true" />
              <span className="text-sm font-semibold text-fg truncate">{file.name}</span>
              {isActive && (
                <Badge variant="accent" className="shrink-0">
                  {t('data.files.active')}
                </Badge>
              )}
            </div>
            <Button type="button" variant="secondary" size="sm" className="hidden sm:inline-flex shrink-0" asChild>
              <a href={downloadHref} download>
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                {t('data.files.downloadBefore')}
              </a>
            </Button>
          </div>
          <dl className="grid grid-cols-2 sm:grid-cols-3 gap-x-3 gap-y-2 text-xs">
            <div>
              <dt className="text-fg-muted">{t('data.files.bookingsLabel')}</dt>
              <dd className="tabular-nums font-medium text-fg">{file.transactionsCount}</dd>
            </div>
            <div>
              <dt className="text-fg-muted">{t('data.files.securities')}</dt>
              <dd className="tabular-nums font-medium text-fg">{file.securitiesCount}</dd>
            </div>
            <div>
              <dt className="text-fg-muted">{t('data.files.accountsAndDepots')}</dt>
              <dd className="tabular-nums font-medium text-fg">
                {`${file.accountsCount} · ${file.portfoliosCount}`}
              </dd>
            </div>
            <div>
              <dt className="text-fg-muted">{t('data.files.backupsLabel')}</dt>
              <dd className="tabular-nums font-medium text-fg">{backupSummary}</dd>
            </div>
            <div>
              <dt className="text-fg-muted">{t('data.files.rulesLabel')}</dt>
              <dd className="font-medium text-fg">
                {hasCustomRules ? t('data.files.rulesCustom') : t('data.files.rulesDefault')}
              </dd>
            </div>
            <div>
              <dt className="text-fg-muted">{t('data.files.modified')}</dt>
              <dd className="tabular-nums font-medium text-fg">{modifiedDate}</dd>
            </div>
          </dl>
          <Button type="button" variant="secondary" size="sm" className="w-full sm:hidden" asChild>
            <a href={downloadHref} download>
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              {t('data.files.downloadBeforeExt', { ext: fileExt })}
            </a>
          </Button>
        </div>

        {showBackupToggle ? (
          <div className="rounded-lg border border-border bg-surface-subtle/60 p-3 space-y-2.5">
            <Switch
              checked={deleteBackups}
              onCheckedChange={setDeleteBackups}
              disabled={busy}
              label={
                totalBackupsCount > 0 && hasCustomRules
                  ? t('data.files.deleteBackupsAndRulesLabel', { count: totalBackupsCount })
                  : totalBackupsCount > 0
                    ? t('data.files.deleteBackupsLabel', { count: totalBackupsCount })
                    : t('data.files.deleteRulesOnlyLabel')
              }
              className="w-full justify-between text-left text-fg"
            />
            {deleteBackups ? (
              <Notice tone="warning">
                {totalBackupsCount > 0
                  ? t('data.files.deleteBackupsOnWarning', { count: totalBackupsCount })
                  : t('data.files.deleteRulesOnlyOnWarning')}
              </Notice>
            ) : (
              <p className="flex items-start gap-2 text-xs text-fg-muted leading-relaxed">
                <span className="mt-1.5 h-1.5 w-1.5 rounded-full bg-positive shrink-0" aria-hidden="true" />
                <span>{backupOffHint}</span>
              </p>
            )}
          </div>
        ) : (
          <p className="flex items-start gap-2 rounded-lg border border-border/70 bg-surface-subtle/60 px-3 py-2 text-xs text-fg-muted leading-relaxed">
            <span className="mt-1.5 h-1.5 w-1.5 rounded-full bg-positive shrink-0" aria-hidden="true" />
            <span>{t('data.files.deleteBackupsOffHintFresh')}</span>
          </p>
        )}

        <FormField
          label={t('data.files.confirmNameLabel')}
          labelAside={
            <code className="rounded border border-border bg-surface-subtle px-1.5 py-0.5 font-mono text-xs text-fg select-none">
              {file.name}
            </code>
          }
        >
          {(f) => (
            <div className="relative">
              <Input
                {...f}
                value={confirmName}
                onChange={(e) => setConfirmName(e.target.value)}
                placeholder={file.name}
                aria-label={t('data.files.confirmNameInputLabel')}
                autoComplete="off"
                spellCheck={false}
                disabled={busy}
                className="pr-9 font-mono"
              />
              <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center" aria-hidden="true">
                {nameMatches ? (
                  <Check className="h-4 w-4 text-positive" />
                ) : (
                  <Lock className="h-4 w-4 text-fg-subtle" />
                )}
              </span>
            </div>
          )}
        </FormField>

        <MutationError mutation={deleteMutation} />
      </div>
    </BottomSheet>
  );
}

function NewFile({ onCreated, onCancel }: { onCreated: (id: string) => void; onCancel: () => void }) {
  const { t } = useTranslation();
  const writeLock = useWriteLockReason();
  const create = useAddPortfolioFileMutation();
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
            <PortfolioFileImport onImported={(f) => onCreated(f.id)} />
          </div>
        </PageSection>
      )}
      <EditorPane
        formId="file-new"
        title={t('data.files.createTitle')}
        draft={null}
        isNew
        dirty={Boolean(name.trim())}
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
                <SelectTrigger {...f} className="w-full">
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
