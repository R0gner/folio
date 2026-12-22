import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileSpreadsheet,
  FileText,
  Search,
  X,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { CsvImportPreset, ImportFileResult, ImportPreviewItem, ImportResponse } from '@/api/types';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Checkbox } from '@/components/ui/Checkbox';
import { ModalDialog } from '@/components/ui/Dialog';
import { DropZone } from '@/components/ui/DropZone';
import type { DataTableColumn } from '@/components/ui/DataTable';
import { FormField } from '@/components/ui/FormField';
import { PagedList } from '@/components/ui/PagedList';
import { ProgressBar } from '@/components/ui/ProgressBar';
import { Notice } from '@/components/ui/Notice';
import { ErrorBanner } from '@/components/ui/QueryState';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/Select';
import { ImportFileStatus, ImportProblems } from '@/components/domain/ImportFileStatus';
import { TransactionBadge } from '@/components/ui/TransactionBadge';
import { IMPORT_RETURN, usePickedSecurity } from '@/hooks/useNewSecurity';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useAccountsQuery, useImportMutation, useInstrumentsQuery } from '@/hooks/useQueries';
import { cn } from '@/lib/cn';
import { errorMessage } from '@/lib/errors';
import { formatCurrency, formatDate, formatShares } from '@/lib/format';
import { shareCountText } from '@/lib/shareCount';
import { chooseAll, isChosen, summarizeChoice, type ImportChoice } from '@/lib/importChoice';
import { rememberImportTarget, resolveImportTarget } from '@/lib/importTarget';
import { detectImportKind, withImportExtension } from '@/lib/sharedFiles';

/** What an import needs to go on after one of its securities was searched online. */
export interface PausedImport {
  files: File[];
  csvPreset: CsvImportPreset;
  portfolioUuid: string;
  accountUuid: string;
  manualTarget: boolean;
  choice: ImportChoice;
  isin: string;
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

  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [fileKind, setFileKind] = useState<'pdf' | 'csv' | null>(null);
  const [csvPreset, setCsvPreset] = useState<CsvImportPreset>(resumed?.csvPreset ?? 'auto');
  const [portfolioUuid, setPortfolioUuid] = useState<string>(resumed?.portfolioUuid ?? '');
  const [accountUuid, setAccountUuid] = useState<string>(resumed?.accountUuid ?? '');
  const [choice, setChoice] = useState<ImportChoice>(resumed?.choice ?? {});
  const [localError, setLocalError] = useState<string | null>(initialError ?? null);
  const [preview, setPreview] = useState<ImportResponse | null>(null);
  const [committed, setCommitted] = useState<ImportResponse | null>(null);
  const [streamed, setStreamed] = useState<{ files: (ImportFileResult | undefined)[]; done: number } | null>(null);
  const runIdRef = useRef(0);
  // Broker-based depot pre-selection never overrides a manual pick (see lib/importTarget).
  const manualTargetRef = useRef(resumed?.manualTarget ?? false);

  const activePortfolios = useMemo(
    () => (accountsData?.portfolios ?? []).filter((p) => !p.retired),
    [accountsData?.portfolios],
  );
  const activeAccounts = useMemo(
    () => (accountsData?.accounts ?? []).filter((a) => !a.retired),
    [accountsData?.accounts],
  );

  const effectivePortfolioUuid = portfolioUuid || activePortfolios[0]?.uuid || '';
  const effectiveAccountUuid = useMemo(() => {
    if (accountUuid) return accountUuid;
    const chosenPortfolio = activePortfolios.find((p) => p.uuid === effectivePortfolioUuid);
    if (chosenPortfolio?.referenceAccountUuid) return chosenPortfolio.referenceAccountUuid;
    return activeAccounts[0]?.uuid || '';
  }, [accountUuid, activePortfolios, effectivePortfolioUuid, activeAccounts]);

  const resetState = useCallback(() => {
    setSelectedFiles((prev) => (prev.length === 0 ? prev : []));
    setFileKind(null);
    setCsvPreset('auto');
    setChoice({});
    setLocalError(null);
    setPreview(null);
    setCommitted(null);
    setStreamed(null);
    runIdRef.current++;
    manualTargetRef.current = false;
    resetImport();
  }, [resetImport]);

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
        portfolio?: string;
        account?: string;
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
          dryRun: true,
          portfolioUuid: (opts?.portfolio ?? effectivePortfolioUuid) || undefined,
          accountUuid: (opts?.account ?? effectiveAccountUuid) || undefined,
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
    [csvPreset, effectiveAccountUuid, effectivePortfolioUuid, mutateImport],
  );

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
      const base = mode === 'add' ? selectedFiles : [];
      const isSame = (x: File, y: File) => x.name === y.name && x.size === y.size;
      const combined = [...base, ...normalized.filter((f) => !base.some((b) => isSame(b, f)))];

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

  // Banks recognized in the current preview (one per file; unrecognized files are skipped).
  const recognizedBanks = useMemo(
    () =>
      new Set(
        (preview?.files ?? [])
          .filter((f) => f.itemCount > 0 && f.extractorLabel)
          .map((f) => f.extractorLabel as string),
      ),
    [preview],
  );
  // One import books into one depot, so documents from different banks go in separate imports.
  const mixedBanks = recognizedBanks.size > 1;

  // Pre-select the depot that belongs to the recognized bank (see lib/importTarget).
  useEffect(() => {
    if (!preview || manualTargetRef.current || !selectedFileId || !fileKind || recognizedBanks.size !== 1) return;
    const [label] = recognizedBanks;
    const target = resolveImportTarget(selectedFileId, label, activePortfolios, activeAccounts);
    if (!target || target.portfolioUuid === effectivePortfolioUuid) return;
    const account =
      target.accountUuid ??
      activePortfolios.find((p) => p.uuid === target.portfolioUuid)?.referenceAccountUuid ??
      '';
    setPortfolioUuid(target.portfolioUuid);
    setAccountUuid(account);
    // Duplicate detection is per depot, so the preview must be recomputed for the new target.
    runPreview(selectedFiles, fileKind, { portfolio: target.portfolioUuid, account });
  }, [activeAccounts, activePortfolios, effectivePortfolioUuid, fileKind, preview, recognizedBanks, runPreview, selectedFileId, selectedFiles]);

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

  const handleCommit = () => {
    if (!fileKind || selectedFiles.length === 0) return;
    setLocalError(null);
    importMutation.mutate(
      {
        kind: fileKind,
        files: selectedFiles,
        preset: fileKind === 'csv' ? csvPreset : undefined,
        dryRun: false,
        portfolioUuid: effectivePortfolioUuid || undefined,
        accountUuid: effectiveAccountUuid || undefined,
        items: summary.chosen,
      },
      {
        onSuccess: (res) => {
          setCommitted(res);
          const labels = new Set(
            res.files.filter((f) => f.itemCount > 0 && f.extractorLabel).map((f) => f.extractorLabel as string),
          );
          if (selectedFileId && labels.size === 1 && effectivePortfolioUuid) {
            rememberImportTarget(selectedFileId, [...labels][0], {
              portfolioUuid: effectivePortfolioUuid,
              accountUuid: effectiveAccountUuid || undefined,
            });
          }
        },
      },
    );
  };

  // PP finds a document's security by its ISIN, so one added in between is matched by the next preview.
  const newSecurities = useMemo(() => {
    const byIsin = new Map<string, ImportPreviewItem>();
    for (const it of preview?.items ?? []) {
      if (it.newSecurity && it.isin && isChosen(it, choice) && !byIsin.has(it.isin)) byIsin.set(it.isin, it);
    }
    return [...byIsin.values()];
  }, [preview, choice]);
  const picked = usePickedSecurity(IMPORT_RETURN);
  const instruments = useInstrumentsQuery(Boolean(picked)).data?.instruments;
  const unmatched =
    newSecurities.some((it) => it.isin === resumed?.isin) && instruments?.find((i) => i.uuid === picked);

  const error =
    localError ??
    (importMutation.isError ? errorMessage(importMutation.error) : mixedBanks ? t('import.mixedBanksError') : undefined);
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
            <WhyNot item={item} />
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
      default:
        return t('import.presetAuto');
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
        disabled={summary.chosen.length === 0 || mixedBanks || importMutation.isPending}
        busy={importMutation.isPending}
        onClick={handleCommit}
      >
        {/* The footer stays in view however long the file list gets, so it carries the status. */}
        {committing
          ? t('import.importing')
          : analyzing
            ? t('import.previewLoading')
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
                <ImportProblems problems={committed.files.flatMap((f) => f.problems)} className="text-left" />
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
                    <ErrorBanner message={error} />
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

                {/* Target Depot, Account, CSV Preset */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <FormField label={t('import.targetDepot')}>
                    {(field) => (
                      <Select
                        value={effectivePortfolioUuid}
                        disabled={activePortfolios.length === 0}
                        onValueChange={(val) => {
                          manualTargetRef.current = true;
                          setPortfolioUuid(val);
                          if (selectedFiles.length > 0 && fileKind) {
                            runPreview(selectedFiles, fileKind, { portfolio: val });
                          }
                        }}
                      >
                        <SelectTrigger {...field} className="w-full">
                          <SelectValue placeholder={t('import.noActiveDepot')} />
                        </SelectTrigger>
                        <SelectContent>
                          {activePortfolios.map((p) => (
                            <SelectItem key={p.uuid} value={p.uuid}>
                              {p.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  </FormField>

                  <FormField label={t('import.targetAccount')}>
                    {(field) => (
                      <Select
                        value={effectiveAccountUuid}
                        disabled={activeAccounts.length === 0}
                        onValueChange={(val) => {
                          manualTargetRef.current = true;
                          setAccountUuid(val);
                          if (selectedFiles.length > 0 && fileKind) {
                            runPreview(selectedFiles, fileKind, { account: val });
                          }
                        }}
                      >
                        <SelectTrigger {...field} className="w-full">
                          <SelectValue placeholder={t('import.noActiveAccount')} />
                        </SelectTrigger>
                        <SelectContent>
                          {activeAccounts.map((a) => (
                            <SelectItem key={a.uuid} value={a.uuid}>
                              {a.name} ({a.currency})
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  </FormField>

                  {fileKind === 'csv' && (
                    <FormField label={t('import.csvPreset')}>
                      {(field) => (
                        <Select
                          value={csvPreset}
                          onValueChange={(val) => {
                            const next = val as CsvImportPreset;
                            setCsvPreset(next);
                            if (selectedFiles.length > 0) {
                              runPreview(selectedFiles, 'csv', { preset: next });
                            }
                          }}
                        >
                          <SelectTrigger {...field} className="w-full">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {CSV_PRESETS.map((p) => (
                              <SelectItem key={p} value={p}>
                                {presetLabel(p)}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      )}
                    </FormField>
                  )}

                </div>

                {/* Preview Result */}
                {preview && (
                  <div className="space-y-3">
                    {unmatched && !refreshing && (
                      <Notice tone="warning">
                        {t('import.stillNew', { name: unmatched.name, isin: resumed?.isin })}
                      </Notice>
                    )}
                    {newSecurities.length > 0 && (
                      <section className="rounded-lg border border-border overflow-hidden" aria-labelledby="import-new-securities">
                        <div className="px-3 py-2.5">
                          <h3 id="import-new-securities" className="text-xs font-semibold text-fg">
                            {t('import.newSecurities')}
                          </h3>
                          <p className="mt-0.5 text-xs text-fg-muted">{t('import.newSecuritiesHint')}</p>
                        </div>
                        <PagedList
                          rows={newSecurities}
                          rowType="object"
                          getRowKey={(it) => it.isin!}
                          getRowAriaLabel={(it) => t('import.searchOnline', { name: it.securityName ?? it.isin })}
                          isRowClickable={() => !committing}
                          getRowHref={() => undefined}
                          onRowClick={(it) =>
                            onSearchSecurity({
                              files: selectedFiles,
                              csvPreset,
                              portfolioUuid,
                              accountUuid,
                              manualTarget: manualTargetRef.current,
                              choice,
                              isin: it.isin!,
                            })
                          }
                          compact
                          borderedTop
                          columns={[
                            {
                              id: 'name',
                              header: t('transactions.security'),
                              fill: true,
                              cell: (it) => (
                                <>
                                  <div className="truncate font-medium text-fg">{it.securityName ?? it.isin}</div>
                                  <div className="text-[11px] text-fg-subtle truncate">{it.isin}</div>
                                </>
                              ),
                            },
                            {
                              id: 'search',
                              header: '',
                              align: 'right',
                              cell: () => <Search className="inline h-4 w-4 text-accent" aria-hidden="true" />,
                            },
                          ]}
                        />
                      </section>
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
                              <WhyNot item={it} />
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

/** Why an item cannot be ticked. */
function WhyNot({ item }: { item: ImportPreviewItem }) {
  const { t } = useTranslation();
  if (item.importable) return null;
  return (
    <div className={cn('text-[11px] break-words', item.sameDocumentAs ? 'text-warning' : 'text-negative')}>
      {item.sameDocumentAs ? t('import.sameDocumentAs', { name: item.sameDocumentAs }) : item.warnings[0]}
    </div>
  );
}
