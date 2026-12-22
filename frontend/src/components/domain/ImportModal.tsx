import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileSpreadsheet,
  FileText,
  X,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { CsvImportPreset, CsvMapping, ImportFileResult, ImportPreviewItem, ImportResponse } from '@/api/types';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Checkbox } from '@/components/ui/Checkbox';
import { ModalDialog } from '@/components/ui/Dialog';
import { DropZone } from '@/components/ui/DropZone';
import type { DataTableColumn } from '@/components/ui/DataTable';
import { FormField } from '@/components/ui/FormField';
import { PagedList } from '@/components/ui/PagedList';
import { ProgressBar } from '@/components/ui/ProgressBar';
import { ErrorBanner } from '@/components/ui/QueryState';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/Select';
import { ImportCsvColumns, type CsvRemember } from '@/components/domain/ImportCsvColumns';
import { ImportFileStatus, ImportProblems } from '@/components/domain/ImportFileStatus';
import { ImportNewSecurities } from '@/components/domain/ImportNewSecurities';
import { ImportOptionFields } from '@/components/domain/ImportOptionFields';
import { ImportTargetFields } from '@/components/domain/ImportTargetFields';
import { TransactionBadge } from '@/components/ui/TransactionBadge';
import { IMPORT_RETURN, usePickedSecurity } from '@/hooks/useNewSecurity';
import { usePersistentState } from '@/hooks/usePersistentState';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useAccountsQuery, useCsvTemplatesQuery, useImportMutation, useInstrumentsQuery, useSaveCsvTemplateMutation } from '@/hooks/useQueries';
import { cn } from '@/lib/cn';
import { isDateOpen, templateNameFor, templateOf } from '@/lib/csvMapping';
import { errorMessage } from '@/lib/errors';
import { formatCurrency, formatDate, formatShares } from '@/lib/format';
import { shareCountText } from '@/lib/shareCount';
import { chooseAll, isChosen, summarizeChoice, type ImportChoice } from '@/lib/importChoice';
import { recallImportSecurities, rememberImportSecurities, toRequestSecurities, type ImportSecurities } from '@/lib/importSecurity';
import {
  DEFAULT_IMPORT_OPTIONS,
  isImportOptions,
  rememberImportTarget,
  resolveImportTarget,
  targetGroups,
  targetOf,
  toRequestTargets,
  type ImportOptions,
  type ImportTarget,
  type ImportTargets,
} from '@/lib/importTarget';
import { addImportFiles, detectImportKind, withImportExtension } from '@/lib/sharedFiles';

/** What an import needs to go on after one of its securities was searched online. */
export interface PausedImport {
  files: File[];
  csvPreset: CsvImportPreset;
  csvMapping: CsvMapping | null;
  csvRemember: Partial<CsvRemember>;
  targets: ImportTargets;
  securities: ImportSecurities;
  choice: ImportChoice;
  /** What is searched, and for which of the documents' securities. */
  search: { text: string; key: string };
}

interface ImportModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Files handed over by the OS (share sheet / "Open with"); previewed once accounts are loaded. */
  initialFiles?: File[];
  /** Shown on open, e.g. when a share from another app could not be received. */
  initialError?: string;
  /** Goes on with this import instead of starting a new one. */
  resumed?: PausedImport;
  /** Leaves for the online search of a security; the import comes back as `resumed`. */
  onSearchSecurity: (paused: PausedImport) => void;
}

const CSV_PRESETS: CsvImportPreset[] = ['auto', 'scalable', 'traderepublic', 'xtb', 'generic'];
// Rows the import leaves out: security and amount muted and struck through.
const LEFT_OUT_ROW = '[&_.skip-strike]:line-through [&_.skip-strike]:text-fg-muted';

export function ImportModal({ open, onOpenChange, initialFiles, initialError, resumed, onSearchSecurity }: ImportModalProps) {
  const { t } = useTranslation();
  const { locale, currency, selectedFileId } = usePortfolio();
  const { data: accountsData } = useAccountsQuery();
  const importMutation = useImportMutation();
  const { mutate: mutateImport, reset: resetImport } = importMutation;
  const prevOpenRef = useRef(open);
  const saveTemplate = useSaveCsvTemplateMutation();
  const { reset: resetTemplate } = saveTemplate;

  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [fileKind, setFileKind] = useState<'pdf' | 'csv' | null>(null);
  const [csvPreset, setCsvPreset] = useState<CsvImportPreset>(resumed?.csvPreset ?? 'auto');
  const [csvMapping, setCsvMapping] = useState<CsvMapping | null>(resumed?.csvMapping ?? null);
  const [csvRemember, setCsvRemember] = useState<Partial<CsvRemember>>(resumed?.csvRemember ?? {});
  // A changed template is not "the template" any more for the server, but it is what gets the changes.
  const [lastTemplate, setLastTemplate] = useState<string | null>(null);
  const [targets, setTargets] = useState<ImportTargets>(resumed?.targets ?? {});
  const picked = usePickedSecurity(IMPORT_RETURN);
  const [securities, setSecurities] = useState<ImportSecurities>(() =>
    resumed ? { ...resumed.securities, ...(picked && { [resumed.search.key]: picked }) } : {},
  );
  const [options, setOptions] = usePersistentState('folio.import.options', DEFAULT_IMPORT_OPTIONS, {
    storage: 'local',
    isValid: isImportOptions,
  });
  const [choice, setChoice] = useState<ImportChoice>(resumed?.choice ?? {});
  const [localError, setLocalError] = useState<string | null>(initialError ?? null);
  const [preview, setPreview] = useState<ImportResponse | null>(null);
  const [committed, setCommitted] = useState<ImportResponse | null>(null);
  const [streamed, setStreamed] = useState<{ files: (ImportFileResult | undefined)[]; done: number } | null>(null);
  const runIdRef = useRef(0);

  const activePortfolios = useMemo(
    () => (accountsData?.portfolios ?? []).filter((p) => !p.retired),
    [accountsData?.portfolios],
  );
  const activeAccounts = useMemo(
    () => (accountsData?.accounts ?? []).filter((a) => !a.retired),
    [accountsData?.accounts],
  );

  const resetState = useCallback(() => {
    setSelectedFiles((prev) => (prev.length === 0 ? prev : []));
    setFileKind(null);
    setCsvPreset('auto');
    setCsvMapping(null);
    setCsvRemember({});
    setLastTemplate(null);
    resetTemplate();
    setChoice({});
    setTargets({});
    setSecurities({});
    setLocalError(null);
    setPreview(null);
    setCommitted(null);
    setStreamed(null);
    runIdRef.current++;
    resetImport();
  }, [resetImport, resetTemplate]);

  useEffect(() => {
    if (prevOpenRef.current && !open) {
      resetState();
    }
    prevOpenRef.current = open;
  }, [open, resetState]);

  const runPreview = useCallback(
    (
      files: File[],
      kind: 'pdf' | 'csv',
      opts?: {
        preset?: CsvImportPreset;
        mapping?: CsvMapping | null;
        targets?: ImportTargets;
        securities?: ImportSecurities;
        options?: ImportOptions;
      },
    ) => {
      setLocalError(null);
      setCommitted(null);
      // Results of the files analyzed so far; events of an outdated run are ignored.
      const runId = ++runIdRef.current;
      setStreamed(kind === 'pdf' ? { files: Array<ImportFileResult | undefined>(files.length).fill(undefined), done: 0 } : null);
      mutateImport(
        {
          kind,
          files,
          onFile: (p) => {
            if (runIdRef.current !== runId) return;
            setStreamed((prev) =>
              prev && {
                files: prev.files.map((r, i) => (i === p.index ? p.file : r)),
                done: Math.max(prev.done, p.done),
              },
            );
          },
          preset: kind === 'csv' ? (opts?.preset ?? csvPreset) : undefined,
          mapping: (kind === 'csv' && (opts?.mapping === undefined ? csvMapping : opts.mapping)) || undefined,
          dryRun: true,
          settings: {
            ...(opts?.options ?? options),
            targets: toRequestTargets(opts?.targets ?? targets),
            securities: toRequestSecurities(opts?.securities ?? securities),
          },
        },
        {
          onSuccess: (res) => {
            setPreview(res);
          },
          onSettled: () => {
            if (runIdRef.current === runId) setStreamed(null);
          },
        },
      );
    },
    [csvMapping, csvPreset, mutateImport, options, securities, targets],
  );

  /** Other targets or securities: duplicates depend on both, so the preview is computed again. */
  const changeDestination = useCallback(
    (next: { targets?: ImportTargets; securities?: ImportSecurities }) => {
      if (next.targets) setTargets(next.targets);
      if (next.securities) setSecurities(next.securities);
      if (selectedFiles.length > 0 && fileKind) runPreview(selectedFiles, fileKind, next);
    },
    [fileKind, runPreview, selectedFiles],
  );

  const changeOptions = (next: ImportOptions) => {
    setOptions(next);
    // The other options do not change what the preview shows.
    if (next.convertToDelivery !== options.convertToDelivery && fileKind) runPreview(selectedFiles, fileKind, { options: next });
  };

  const handleFilesSelected = useCallback(
    (fileList: FileList | File[], mode: 'add' | 'replace' = 'add') => {
      const incoming = Array.from(fileList);
      if (incoming.length === 0) return;

      const kinds = incoming.map(detectImportKind);
      if (kinds.some((k) => k === null)) {
        setLocalError(t('import.unsupportedFile'));
        return;
      }
      const normalized = incoming.map((f, i) => withImportExtension(f, kinds[i] as 'pdf' | 'csv'));
      const combined = addImportFiles(mode === 'add' ? selectedFiles : [], normalized);

      const combinedKinds = new Set(combined.map((f) => detectImportKind(f)));
      if (combinedKinds.size > 1 || (combinedKinds.has('csv') && combined.length > 1)) {
        setLocalError(t('import.mixedFilesError'));
        return;
      }

      const kind: 'pdf' | 'csv' = combinedKinds.has('csv') ? 'csv' : 'pdf';
      setSelectedFiles(combined);
      setFileKind(kind);
      runPreview(combined, kind);
    },
    [runPreview, selectedFiles, t],
  );

  const handleRemoveFile = (index: number) => {
    const remaining = selectedFiles.filter((_, i) => i !== index);
    if (remaining.length === 0 || !fileKind) {
      resetState();
      return;
    }
    setSelectedFiles(remaining);
    // A running analysis still includes the removed file, so it restarts (the latest request wins). So it does
    // when the results do not tell the files apart, or a copy of the removed file is no copy any more.
    const name = preview?.files[index]?.filename;
    const ambiguous =
      preview?.files.some((f, i) => i !== index && f.filename === name) || preview?.items.some((it) => it.sameDocumentAs === name);
    if (importMutation.isPending || ambiguous) {
      runPreview(remaining, fileKind);
      return;
    }
    // Every document is extracted on its own (no merging across files) and duplicates are checked
    // against the portfolio only, so the other files' results stay valid: no new request.
    setPreview((prev) => {
      if (!prev || prev.files.length !== selectedFiles.length) return prev;
      // The server reports sanitized file names, so results are matched by position.
      const removed = prev.files[index].filename;
      return {
        ...prev,
        files: prev.files.filter((_, i) => i !== index),
        items: prev.items.filter((it) => it.filename !== removed),
      };
    });
  };

  const committing = importMutation.isPending && importMutation.variables?.dryRun === false;
  const analyzing = importMutation.isPending && !committing;
  // A preview is recomputed while the previous one stays visible (dimmed), never blanked.
  const refreshing = analyzing && preview !== null;

  const hasNewSecurities = (preview?.newSecurities.length ?? 0) > 0;
  const instruments = useInstrumentsQuery(hasNewSecurities).data?.instruments;

  // Pre-select the depot that belongs to each recognized bank (see lib/importTarget), and the securities
  // an earlier import was booked on. Not after the import: it has just remembered both, and another preview
  // would replace its result.
  useEffect(() => {
    if (!preview || committed || !selectedFileId || !fileKind) return;
    const found: Record<string, ImportTarget> = {};
    for (const { key, bank, portfolioUuid } of targetGroups(preview.files, targets)) {
      if (!bank || key in targets) continue;
      const target = resolveImportTarget(selectedFileId, bank, activePortfolios, activeAccounts);
      if (target && (target.portfolioUuid !== portfolioUuid || target.accountUuids.length > 0)) found[key] = target;
    }
    const recalled = recallImportSecurities(selectedFileId, preview.newSecurities, securities, (uuid) =>
      (instruments ?? []).some((i) => i.uuid === uuid),
    );
    if (Object.keys(found).length + Object.keys(recalled).length === 0) return;
    changeDestination({ targets: { ...targets, ...found }, securities: { ...securities, ...recalled } });
  }, [activeAccounts, activePortfolios, changeDestination, committed, fileKind, instruments, preview, securities, selectedFileId, targets]);

  // Consume OS-provided files exactly once, after accounts load so the preview targets the
  // same default portfolio/account as a manual pick would.
  const initialFilesConsumedRef = useRef(false);
  useEffect(() => {
    const files = resumed?.files ?? initialFiles;
    if (initialFilesConsumedRef.current || !files?.length || !accountsData) return;
    initialFilesConsumedRef.current = true;
    handleFilesSelected(files, 'replace');
  }, [accountsData, handleFilesSelected, initialFiles, resumed]);

  const summary = useMemo(() => summarizeChoice(preview?.items ?? [], choice), [preview, choice]);

  const templates = useCsvTemplatesQuery(fileKind === 'csv').data?.templates.map((x) => x.name) ?? [];
  const csv = fileKind === 'csv' ? (preview?.files[0]?.csv ?? null) : null;
  if (csv?.template && csv.template !== lastTemplate) setLastTemplate(csv.template);
  const savedTemplate = [csv?.template, csvPreset].find((name) => name && templates.includes(name)) ?? null;
  // Without a header there is nothing to recognize the next file by.
  const remember: CsvRemember | null =
    csv?.header && csv.missing.length === 0 && (csvMapping || !csv.complete)
      ? {
          on: csvRemember.on ?? true,
          name: csvRemember.name ?? lastTemplate ?? templateNameFor(selectedFiles[0]?.name ?? '', templates),
        }
      : null;
  const dateOpen = csv?.columns.some((c) => isDateOpen(c)) ?? false;
  const columnsRef = useRef<HTMLDivElement>(null);

  const changeMapping = (mapping: CsvMapping | null, preset = csvPreset) => {
    setCsvMapping(mapping);
    setCsvPreset(preset);
    runPreview(selectedFiles, 'csv', { mapping, preset });
  };

  const showOpenDate = () => {
    const field = columnsRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
    const folded = field?.closest('details');
    if (folded) folded.open = true;
    field?.focus();
    field?.scrollIntoView({ block: 'center' });
  };

  const handleCommit = () => {
    if (!fileKind || selectedFiles.length === 0) return;
    if (dateOpen) {
      showOpenDate();
      return;
    }
    setLocalError(null);
    importMutation.mutate(
      {
        kind: fileKind,
        files: selectedFiles,
        preset: fileKind === 'csv' ? csvPreset : undefined,
        mapping: (fileKind === 'csv' && csvMapping) || undefined,
        dryRun: false,
        settings: { ...options, targets: toRequestTargets(targets), securities: toRequestSecurities(securities) },
        items: summary.chosen,
      },
      {
        onSuccess: (res) => {
          setCommitted(res);
          if (csv && remember?.on && remember.name.trim()) {
            saveTemplate.mutate({ name: remember.name.trim(), mapping: templateOf(csv, csvMapping) });
          }
          if (selectedFileId) rememberImportSecurities(selectedFileId, res.newSecurities);
          for (const group of targetGroups(res.files, targets)) {
            if (selectedFileId && group.bank && !group.single) rememberImportTarget(selectedFileId, group.bank, targetOf(group));
          }
        },
      },
    );
  };

  // Only those of ticked entries; an assigned one stays, as its entries cannot be ticked if it does not fit.
  const newSecurities = useMemo(() => {
    const used = new Set((preview?.items ?? []).filter((it) => isChosen(it, choice)).map((it) => it.newSecurityKey));
    return (preview?.newSecurities ?? []).filter((s) => s.securityUuid || used.has(s.key));
  }, [preview, choice]);

  const error =
    localError ??
    (importMutation.isError ? errorMessage(importMutation.error) : undefined);
  const errorRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ block: 'nearest' });
  }, [error]);

  const previewColumns = useMemo<DataTableColumn<ImportPreviewItem>[]>(
    () => [
      {
        id: 'date',
        header: t('transactions.date'),
        cellClassName: 'tabular-nums text-fg-muted whitespace-nowrap',
        cell: (item) => formatDate(item.date, locale, 'short'),
      },
      {
        id: 'type',
        header: t('transactions.type'),
        cellClassName: 'whitespace-nowrap',
        cell: (item) => <TransactionBadge type={item.type} compact />,
      },
      {
        id: 'security',
        header: t('transactions.security'),
        cellClassName: 'max-w-[200px]',
        cell: (item) => (
          <div className="min-w-0">
            <div className="skip-strike truncate font-medium text-fg">
              {item.securityName || item.isin || '—'}
            </div>
            {(item.isin || item.ticker) && (
              <div className="text-[11px] text-fg-subtle truncate">
                {[item.isin, item.ticker].filter(Boolean).join(' · ')}
              </div>
            )}
            <ItemReason item={item} />
          </div>
        ),
      },
      {
        id: 'shares',
        header: t('transactions.shares'),
        align: 'right',
        cellClassName: 'tabular-nums text-fg-muted whitespace-nowrap',
        cell: (item) =>
          item.shares !== null && item.shares !== 0 ? formatShares(item.shares, locale) : '—',
      },
      {
        id: 'amount',
        header: t('transactions.amount'),
        align: 'right',
        cellClassName: 'skip-strike tabular-nums font-medium text-fg whitespace-nowrap',
        cell: (item) => formatCurrency(item.amount, item.currency || currency, locale),
      },
      {
        id: 'status',
        header: t('import.status'),
        align: 'right',
        cellClassName: 'whitespace-nowrap',
        cell: (item) => (
          <div className="inline-flex items-center justify-end gap-1">
            {item.importable && item.warnings.length > 0 && (
              <span title={item.warnings.join('\n')}>
                <AlertTriangle className="h-3.5 w-3.5 text-warning" aria-label={item.warnings[0]} />
              </span>
            )}
            <StatusBadge item={item} />
          </div>
        ),
      },
    ],
    [t, locale, currency],
  );

  const presetLabel = (preset: CsvImportPreset) => {
    switch (preset) {
      case 'scalable':
        return t('import.presetScalable');
      case 'traderepublic':
        return t('import.presetTradeRepublic');
      case 'xtb':
        return t('import.presetXtb');
      case 'generic':
        return t('import.presetGeneric');
      case 'auto':
        return t('import.presetAuto');
      default:
        return preset;
    }
  };

  const footer = committed ? (
    <Button variant="default" size="sm" onClick={() => onOpenChange(false)}>
      {t('import.close')}
    </Button>
  ) : (
    <>
      <Button variant="secondary" size="sm" onClick={() => onOpenChange(false)}>
        {t('import.cancel')}
      </Button>
      <Button
        variant="default"
        size="sm"
        disabled={summary.chosen.length === 0 || importMutation.isPending}
        busy={importMutation.isPending}
        onClick={handleCommit}
      >
        {/* The footer stays in view however long the file list gets, so it carries the status. */}
        {committing
          ? t('import.importing')
          : analyzing
            ? t('import.previewLoading')
            : dateOpen && summary.chosen.length > 0
              ? t('import.columns.chooseDate')
              : t('import.importButton', { count: summary.chosen.length })}
      </Button>
    </>
  );

  return (
    <ModalDialog
      open={open}
      onOpenChange={onOpenChange}
      size="lg"
      title={t('import.title')}
      description={t('import.subtitle')}
      footer={footer}
    >
      {committed ? (
              <div className="rounded-xl border border-positive/30 bg-positive/8 p-5 text-center space-y-3">
                <CheckCircle2 className="h-10 w-10 text-positive mx-auto" aria-hidden="true" />
                <div>
                  <h3 className="text-base font-semibold text-fg">{t('import.doneTitle')}</h3>
                  <p className="text-sm text-fg-muted mt-1">
                    {[
                      t('import.doneImported', { count: committed.importedCount }),
                      committed.items.length > committed.importedCount &&
                        t('import.doneLeftOut', { count: committed.items.length - committed.importedCount }),
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                </div>
                {/* Said again after the import: these rows still have to be booked by hand. */}
                <ImportProblems done problems={committed.files.flatMap((f) => f.problems)} className="text-left" />
                {saveTemplate.isSuccess && (
                  <p className="text-xs text-fg-muted">{t('import.columns.remembered', { name: saveTemplate.variables.name })}</p>
                )}
                {saveTemplate.isError && (
                  <ErrorBanner message={`${t('import.columns.notRemembered')} ${errorMessage(saveTemplate.error)}`} />
                )}
                {committed.backupId && (
                  <div className="inline-flex items-center gap-2 rounded-lg border border-border bg-surface px-3 py-1.5 text-xs text-fg-muted">
                    <span>{t('import.backupCreated')}:</span>
                    <code className="font-mono text-fg">{committed.backupId}</code>
                  </div>
                )}
              </div>
            ) : (
              <>
                <DropZone
                  accept=".pdf,.csv,application/pdf,text/csv"
                  multiple
                  onFiles={(files) => handleFilesSelected(files)}
                  title={t('import.dropzoneTitle')}
                  hint={t('import.dropzoneHint')}
                  buttonLabel={t('import.selectFiles')}
                />

                {/* Right below where the files were picked, so a phone shows it without scrolling past the target fields. */}
                {error && (
                  <div ref={errorRef}>
                    {/* A file that does not fit is no malfunction: the reason is the title. */}
                    <ErrorBanner title={localError ?? undefined} message={localError ? undefined : error} />
                  </div>
                )}

                {/* Selected files with recognized bank, errors and remove buttons */}
                {selectedFiles.length > 0 && (
                  <div className="rounded-lg border border-border">
                    {analyzing && streamed && streamed.files.length > 1 && (
                      // Sticky, so the progress stays in view while scrolling a long file list.
                      <div className="sticky -top-4 md:-top-5 z-10 space-y-1.5 rounded-t-lg border-b border-border bg-surface px-3 py-2.5">
                        <div className="flex items-center justify-between text-xs text-fg-muted tabular-nums">
                          <span>{t('import.previewLoading')}</span>
                          <span>{t('import.progress', { done: streamed.done, total: streamed.files.length })}</span>
                        </div>
                        <ProgressBar value={streamed.done} max={streamed.files.length} label={t('import.previewLoading')} />
                      </div>
                    )}
                    <ul className="divide-y divide-border" aria-label={t('import.selectedFiles')}>
                      {selectedFiles.map((f, i) => {
                        const result =
                          (streamed?.files.length === selectedFiles.length ? streamed.files[i] : undefined) ??
                          (preview && preview.files.length === selectedFiles.length ? preview.files[i] : undefined);
                        const recognized = result && result.itemCount > 0;
                        const FileIcon = fileKind === 'csv' ? FileSpreadsheet : FileText;
                        return (
                          <li key={`${f.name}-${f.size}`} className="flex items-center gap-2.5 px-3 py-2 text-xs">
                            <FileIcon
                              className={cn('h-4 w-4 self-start mt-0.5 shrink-0', result && !recognized ? 'text-negative' : 'text-fg-muted')}
                              aria-hidden="true"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="truncate font-medium text-fg">{f.name}</div>
                              {result ? (
                                <ImportFileStatus result={result} />
                              ) : (
                                <div className={cn('mt-0.5', analyzing ? 'text-fg-subtle animate-pulse' : 'text-negative')}>
                                  {analyzing ? t('import.fileAnalyzing') : importMutation.isError && t('import.fileFailed')}
                                </div>
                              )}
                            </div>
                            <Button
                              type="button"
                              variant="ghost"
                              size="iconSm"
                              className="self-start shrink-0 -my-1 tap:-my-2.5"
                              aria-label={t('import.removeFile', { name: f.name })}
                              onClick={() => handleRemoveFile(i)}
                              disabled={committing}
                            >
                              <X className="h-3.5 w-3.5" />
                            </Button>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                )}

                {csv && (
                  <div ref={columnsRef} className={cn('transition-opacity', refreshing && 'opacity-50')} aria-busy={refreshing || undefined}>
                    <ImportCsvColumns
                      key={`${preview?.files[0]?.document}-${csvPreset}`}
                      layout={csv}
                      mapping={csvMapping}
                      onChange={(mapping) => changeMapping(mapping)}
                      remember={remember}
                      onRemember={setCsvRemember}
                      template={savedTemplate}
                      onTemplateDeleted={() => {
                        setLastTemplate(null);
                        changeMapping(null, 'auto');
                      }}
                      disabled={committing}
                    />
                  </div>
                )}

                {preview && preview.files.some((f) => f.itemCount > 0) && (
                  <ImportTargetFields
                    files={preview.files}
                    targets={targets}
                    portfolios={activePortfolios}
                    accounts={activeAccounts}
                    onChange={(key, target) => {
                      const others = Object.fromEntries(Object.entries(targets).filter(([k]) => k !== key));
                      changeDestination({ targets: target ? { ...others, [key]: target } : others });
                    }}
                  />
                )}
                {selectedFiles.length > 0 && (
                  <div className="grid grid-cols-1 items-start gap-3 sm:grid-cols-2">
                  {fileKind === 'csv' && (
                    <FormField label={t('import.csvPreset')}>
                      {(field) => (
                        <Select
                          value={csvPreset}
                          onValueChange={(val) => {
                            setCsvRemember({});
                            setLastTemplate(null);
                            changeMapping(null, val);
                          }}
                        >
                          <SelectTrigger {...field} className="w-full">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {[...CSV_PRESETS, ...templates].map((p) => (
                              <SelectItem key={p} value={p}>
                                {presetLabel(p)}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      )}
                    </FormField>
                  )}
                    <ImportOptionFields value={options} onChange={changeOptions} />
                  </div>
                )}

                {/* Preview Result */}
                {preview && (
                  <div className="space-y-3">
                    {newSecurities.length > 0 && (
                      <ImportNewSecurities
                        securities={newSecurities}
                        instruments={instruments}
                        disabled={committing}
                        onAssign={(key, uuid) => changeDestination({ securities: { ...securities, [key]: uuid } })}
                        onSearch={(security, text) =>
                          onSearchSecurity({
                            files: selectedFiles,
                            csvPreset,
                            csvMapping,
                            csvRemember: remember ?? csvRemember,
                            targets,
                            securities,
                            choice,
                            search: { text: text || (security.isin ?? security.name ?? ''), key: security.key },
                          })
                        }
                      />
                    )}
                    {/* Extracted Items */}
                    <div
                      className={cn('rounded-lg border border-border overflow-hidden transition-opacity', refreshing && 'opacity-50')}
                      aria-busy={refreshing || undefined}
                    >
                      {summary.possible > 0 && (
                        <div className="border-b border-border px-3.5 py-1.5 md:px-4">
                          <div className="flex items-center justify-between gap-3">
                            <Checkbox
                              checked={summary.all}
                              onCheckedChange={(on) => setChoice(chooseAll(preview.items, choice, on))}
                              label={t(summary.onlyDuplicates ? 'import.chooseAll' : 'import.chooseAllNew')}
                              disabled={committing}
                            />
                            <span className="text-xs text-fg-muted tabular-nums" role="status">
                              {t('import.chosen', { chosen: summary.chosen.length, total: preview.items.length })}
                            </span>
                          </div>
                          {summary.duplicatesLeft > 0 && (
                            <p className="pb-1 text-xs text-fg-muted">{t('import.duplicatesLeft', { count: summary.duplicatesLeft })}</p>
                          )}
                        </div>
                      )}
                      <PagedList
                        rows={preview.items}
                        columns={previewColumns}
                        getRowKey={(it) => it.id}
                        rowType="choice"
                        isChosen={(it) => isChosen(it, choice)}
                        onRowClick={(it) => setChoice((prev) => ({ ...prev, [it.id]: !isChosen(it, prev) }))}
                        isRowClickable={(it) => it.importable && !committing}
                        getRowAriaLabel={() => t('import.chooseItem')}
                        getRowClassName={(it) => (isChosen(it, choice) ? undefined : LEFT_OUT_ROW)}
                        compact
                        emptyTitle={t('import.noItems')}
                        renderMobileRow={(it) => ({
                          main: (
                            <div className="text-xs">
                              <div className="flex items-center gap-1.5">
                                <TransactionBadge type={it.type} compact />
                                <span className="text-fg-muted tabular-nums">{formatDate(it.date, locale, 'short')}</span>
                                <StatusBadge item={it} />
                              </div>
                              <div className="skip-strike font-medium text-fg truncate mt-1">
                                {it.securityName || it.isin || '—'}
                              </div>
                              <ItemReason item={it} />
                            </div>
                          ),
                          aside: (
                            <div className="text-xs tabular-nums">
                              <div className="skip-strike font-semibold text-fg">
                                {formatCurrency(it.amount, it.currency || currency, locale)}
                              </div>
                              {it.shares !== null && it.shares !== 0 && (
                                <div className="text-[11px] text-fg-muted">
                                  {shareCountText(it.shares, t, locale)}
                                </div>
                              )}
                            </div>
                          ),
                        })}
                      />
                    </div>
                  </div>
                )}
              </>
            )}
    </ModalDialog>
  );
}

function StatusBadge({ item }: { item: ImportPreviewItem }) {
  const { t } = useTranslation();
  if (item.duplicate) return <Badge variant="warning">{t('import.statusDuplicate')}</Badge>;
  return item.importable ? <Badge variant="positive">{t('import.statusNew')}</Badge> : <Badge variant="negative">{t('import.statusError')}</Badge>;
}

/** Why an item cannot be ticked, or where the booking stands that makes it a duplicate. */
function ItemReason({ item }: { item: ImportPreviewItem }) {
  const { t } = useTranslation();
  const { locale } = usePortfolio();
  if (item.importable) {
    if (!item.duplicateOf) return null;
    const place = [item.duplicateOf.ownerName, formatDate(item.duplicateOf.date, locale)].filter(Boolean).join(', ');
    return <div className="text-[11px] break-words text-warning">{t('import.alreadyBooked', { place })}</div>;
  }
  return (
    <div className={cn('text-[11px] break-words', item.sameDocumentAs ? 'text-warning' : 'text-negative')}>
      {item.sameDocumentAs ? t('import.sameDocumentAs', { name: item.sameDocumentAs }) : item.missingTarget === 'account'
          ? t('import.noAccountIn', { currency: item.currency })
          : item.missingTarget === 'depot'
            ? t('import.noActiveDepot')
            : item.warnings[0]}
    </div>
  );
}
