import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import {
  AlertTriangle,
  CheckCircle2,
  FileSpreadsheet,
  FileText,
  RefreshCw,
  Upload,
  X,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { CsvImportPreset, ImportPreviewItem, ImportResponse } from '@/api/types';
import { EmptyState, ErrorBanner } from '@/components/domain/StateFeedback';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { DataTable, type DataTableColumn } from '@/components/ui/DataTable';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/Select';
import { TransactionBadge } from '@/components/ui/TransactionBadge';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useAccountsQuery, useImportMutation } from '@/hooks/useQueries';
import { cn } from '@/lib/cn';
import { formatCurrency, formatDate, formatShares } from '@/lib/format';
import { rememberImportTarget, resolveImportTarget } from '@/lib/importTarget';
import { detectImportKind, withImportExtension } from '@/lib/sharedFiles';

interface ImportModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Files handed over by the OS (share sheet / "Open with"); previewed once accounts are loaded. */
  initialFiles?: File[];
  /** Shown on open, e.g. when a share from another app could not be received. */
  initialError?: string;
}

const CSV_PRESETS: CsvImportPreset[] = ['auto', 'scalable', 'traderepublic', 'xtb', 'generic'];

export function ImportModal({ open, onOpenChange, initialFiles, initialError }: ImportModalProps) {
  const { t } = useTranslation();
  const { locale, currency, selectedFileId } = usePortfolio();
  const { data: accountsData } = useAccountsQuery();
  const importMutation = useImportMutation();
  const { mutate: mutateImport, reset: resetImport } = importMutation;
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const prevOpenRef = useRef(open);

  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [fileKind, setFileKind] = useState<'pdf' | 'csv' | null>(null);
  const [csvPreset, setCsvPreset] = useState<CsvImportPreset>('auto');
  const [portfolioUuid, setPortfolioUuid] = useState<string>('');
  const [accountUuid, setAccountUuid] = useState<string>('');
  const [skipDuplicates, setSkipDuplicates] = useState(true);
  const [isDragging, setIsDragging] = useState(false);
  const [localError, setLocalError] = useState<string | null>(initialError ?? null);
  const [preview, setPreview] = useState<ImportResponse | null>(null);
  const [committed, setCommitted] = useState<ImportResponse | null>(null);
  const [autoTargetLabel, setAutoTargetLabel] = useState<string | null>(null);
  // Auto pre-selection runs at most once per file selection and never overrides a manual pick.
  const targetPickedRef = useRef(false);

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
    setLocalError(null);
    setPreview(null);
    setCommitted(null);
    setAutoTargetLabel(null);
    targetPickedRef.current = false;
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
        skipDup?: boolean;
      },
    ) => {
      setLocalError(null);
      setCommitted(null);
      mutateImport(
        {
          kind,
          files,
          preset: kind === 'csv' ? (opts?.preset ?? csvPreset) : undefined,
          dryRun: true,
          portfolioUuid: (opts?.portfolio ?? effectivePortfolioUuid) || undefined,
          accountUuid: (opts?.account ?? effectiveAccountUuid) || undefined,
          skipDuplicates: opts?.skipDup ?? skipDuplicates,
        },
        {
          onSuccess: (res) => {
            setPreview(res);
          },
        },
      );
    },
    [csvPreset, effectiveAccountUuid, effectivePortfolioUuid, mutateImport, skipDuplicates],
  );

  const handleFilesSelected = useCallback(
    (fileList: FileList | File[]) => {
      const files = Array.from(fileList);
      if (files.length === 0) return;

      const pdfs = files
        .filter((f) => detectImportKind(f) === 'pdf')
        .map((f) => withImportExtension(f, 'pdf'));
      const csvs = files
        .filter((f) => detectImportKind(f) === 'csv')
        .map((f) => withImportExtension(f, 'csv'));

      if ((pdfs.length > 0 && csvs.length > 0) || (pdfs.length === 0 && csvs.length === 0)) {
        setLocalError(t('import.mixedFilesError'));
        return;
      }
      if (csvs.length > 1) {
        setLocalError(t('import.mixedFilesError'));
        return;
      }

      const kind: 'pdf' | 'csv' = pdfs.length > 0 ? 'pdf' : 'csv';
      const chosen = kind === 'pdf' ? pdfs : [csvs[0]];
      setSelectedFiles(chosen);
      setFileKind(kind);
      setPreview(null);
      setAutoTargetLabel(null);
      targetPickedRef.current = false;
      runPreview(chosen, kind);
    },
    [runPreview, t],
  );

  // Pre-select the depot that belongs to the recognized broker (see lib/importTarget).
  useEffect(() => {
    if (!preview || preview.dryRun === false || targetPickedRef.current || !selectedFileId || !fileKind) return;
    targetPickedRef.current = true;
    const labels = new Set(
      preview.files.filter((f) => f.itemCount > 0 && f.extractorLabel).map((f) => f.extractorLabel as string),
    );
    if (labels.size !== 1) return;
    const [label] = labels;
    const target = resolveImportTarget(selectedFileId, label, activePortfolios, activeAccounts);
    if (!target || target.portfolioUuid === effectivePortfolioUuid) return;
    const account =
      target.accountUuid ??
      activePortfolios.find((p) => p.uuid === target.portfolioUuid)?.referenceAccountUuid ??
      '';
    setPortfolioUuid(target.portfolioUuid);
    setAccountUuid(account);
    setAutoTargetLabel(label);
    // Duplicate detection is per depot, so the preview must be recomputed for the new target.
    runPreview(selectedFiles, fileKind, { portfolio: target.portfolioUuid, account });
  }, [activeAccounts, activePortfolios, effectivePortfolioUuid, fileKind, preview, runPreview, selectedFileId, selectedFiles]);

  // Consume OS-provided files exactly once, after accounts load so the preview targets the
  // same default portfolio/account as a manual pick would.
  const initialFilesConsumedRef = useRef(false);
  useEffect(() => {
    if (initialFilesConsumedRef.current || !initialFiles?.length || !accountsData) return;
    initialFilesConsumedRef.current = true;
    handleFilesSelected(initialFiles);
  }, [accountsData, handleFilesSelected, initialFiles]);

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      handleFilesSelected(e.dataTransfer.files);
    }
  };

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
        skipDuplicates,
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

  const importableCount = useMemo(() => {
    if (!preview) return 0;
    return preview.items.filter((it) => !(skipDuplicates && it.duplicate)).length;
  }, [preview, skipDuplicates]);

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
            <div className="truncate font-medium text-fg">
              {item.securityName || item.isin || '—'}
            </div>
            {(item.isin || item.ticker) && (
              <div className="text-[11px] text-fg-subtle truncate">
                {[item.isin, item.ticker].filter(Boolean).join(' · ')}
              </div>
            )}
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
        cellClassName: 'tabular-nums font-medium text-fg whitespace-nowrap',
        cell: (item) => formatCurrency(item.amount, item.currency || currency, locale),
      },
      {
        id: 'status',
        header: t('import.status'),
        align: 'right',
        cellClassName: 'whitespace-nowrap',
        cell: (item) => (
          <div className="inline-flex items-center justify-end gap-1">
            {item.warnings.length > 0 && (
              <span title={item.warnings.join('\n')}>
                <AlertTriangle className="h-3.5 w-3.5 text-warning" aria-label={item.warnings[0]} />
              </span>
            )}
            <Badge
              variant={item.duplicate ? 'default' : 'positive'}
              title={item.duplicateReason ?? undefined}
            >
              {item.duplicate ? t('import.statusDuplicate') : t('import.statusNew')}
            </Badge>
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

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs" />
        <Dialog.Content className="fixed inset-x-3 top-1/2 -translate-y-1/2 md:inset-x-auto md:left-1/2 md:-translate-x-1/2 z-50 w-auto md:w-full md:max-w-3xl max-h-[90vh] flex flex-col rounded-xl border border-border bg-surface shadow-2xl focus:outline-none overflow-hidden">
          {/* Header */}
          <div className="flex items-start justify-between gap-3 px-4 py-3.5 md:px-5 border-b border-border shrink-0">
            <div className="min-w-0">
              <Dialog.Title className="text-base font-semibold tracking-tight text-fg">
                {t('import.title')}
              </Dialog.Title>
              <Dialog.Description className="text-xs text-fg-muted mt-0.5">
                {t('import.subtitle')}
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <Button variant="ghost" size="iconSm" aria-label="Close" className="shrink-0">
                <X className="h-4 w-4" />
              </Button>
            </Dialog.Close>
          </div>

          {/* Body */}
          <div className="flex-1 overflow-y-auto p-4 md:p-5 space-y-4">
            {committed ? (
              <div className="rounded-xl border border-positive/30 bg-positive/8 p-5 text-center space-y-3">
                <CheckCircle2 className="h-10 w-10 text-positive mx-auto" aria-hidden="true" />
                <div>
                  <h3 className="text-base font-semibold text-fg">{t('import.doneTitle')}</h3>
                  <p className="text-sm text-fg-muted mt-1">
                    {t('import.doneSummary', {
                      imported: committed.importedCount,
                      skipped: committed.skippedDuplicates,
                    })}
                  </p>
                </div>
                {committed.backupId && (
                  <div className="inline-flex items-center gap-2 rounded-lg border border-border bg-surface px-3 py-1.5 text-xs text-fg-muted">
                    <span>{t('import.backupCreated')}:</span>
                    <code className="font-mono text-fg">{committed.backupId}</code>
                  </div>
                )}
              </div>
            ) : (
              <>
                {/* Dropzone */}
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDragging(true);
                  }}
                  onDragLeave={() => setIsDragging(false)}
                  onDrop={handleDrop}
                  className={cn(
                    'rounded-xl border border-dashed p-5 text-center transition-colors',
                    isDragging
                      ? 'border-accent bg-accent/8'
                      : 'border-border-strong bg-surface-subtle/60 hover:border-accent/60',
                  )}
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    accept=".pdf,.csv,application/pdf,text/csv"
                    className="hidden"
                    onChange={(e) => {
                      if (e.target.files) {
                        handleFilesSelected(e.target.files);
                      }
                      e.target.value = '';
                    }}
                  />
                  <Upload className="h-6 w-6 text-fg-muted mx-auto mb-2" aria-hidden="true" />
                  <p className="text-sm font-medium text-fg">{t('import.dropzoneTitle')}</p>
                  <p className="text-xs text-fg-muted mt-1">{t('import.dropzoneHint')}</p>
                  <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => fileInputRef.current?.click()}
                    >
                      {t('import.selectFiles')}
                    </Button>
                    {selectedFiles.length > 0 && (
                      <Button type="button" variant="ghost" size="sm" onClick={resetState}>
                        {t('import.clearFiles')}
                      </Button>
                    )}
                  </div>
                  {selectedFiles.length > 0 && (
                    <div className="mt-3 flex flex-wrap items-center justify-center gap-1.5">
                      {selectedFiles.map((f) => (
                        <Badge key={f.name} variant="accent" className="gap-1">
                          {fileKind === 'csv' ? (
                            <FileSpreadsheet className="h-3 w-3" aria-hidden="true" />
                          ) : (
                            <FileText className="h-3 w-3" aria-hidden="true" />
                          )}
                          <span className="max-w-[200px] truncate">{f.name}</span>
                        </Badge>
                      ))}
                    </div>
                  )}
                </div>

                {/* Target Depot, Account, CSV Preset & Skip Duplicates */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-fg-muted">
                      {t('import.targetDepot')}
                    </label>
                    <Select
                      value={effectivePortfolioUuid}
                      onValueChange={(val) => {
                        targetPickedRef.current = true;
                        setAutoTargetLabel(null);
                        setPortfolioUuid(val);
                        if (selectedFiles.length > 0 && fileKind) {
                          runPreview(selectedFiles, fileKind, { portfolio: val });
                        }
                      }}
                    >
                      <SelectTrigger aria-label={t('import.targetDepot')} className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {activePortfolios.map((p) => (
                          <SelectItem key={p.uuid} value={p.uuid}>
                            {p.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-medium text-fg-muted">
                      {t('import.targetAccount')}
                    </label>
                    <Select
                      value={effectiveAccountUuid}
                      onValueChange={(val) => {
                        targetPickedRef.current = true;
                        setAutoTargetLabel(null);
                        setAccountUuid(val);
                        if (selectedFiles.length > 0 && fileKind) {
                          runPreview(selectedFiles, fileKind, { account: val });
                        }
                      }}
                    >
                      <SelectTrigger aria-label={t('import.targetAccount')} className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {activeAccounts.map((a) => (
                          <SelectItem key={a.uuid} value={a.uuid}>
                            {a.name} ({a.currency})
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  {fileKind === 'csv' && (
                    <div className="space-y-1">
                      <label className="text-xs font-medium text-fg-muted">
                        {t('import.csvPreset')}
                      </label>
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
                        <SelectTrigger aria-label={t('import.csvPreset')} className="w-full">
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
                    </div>
                  )}

                  <div className="flex items-center justify-between sm:justify-start gap-2 pt-1 sm:pt-5">
                    <label className="inline-flex items-center gap-2 text-xs font-medium text-fg cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={skipDuplicates}
                        onChange={(e) => setSkipDuplicates(e.target.checked)}
                        className="h-4 w-4 rounded border-border accent-[var(--folio-accent)]"
                      />
                      <span>{t('import.skipDuplicates')}</span>
                    </label>
                  </div>
                </div>

                {autoTargetLabel && (
                  <p className="text-xs text-fg-muted" role="status">
                    {t('import.autoTarget', { label: autoTargetLabel })}
                  </p>
                )}

                {/* Error Feedback */}
                {(localError || importMutation.isError) && (
                  <ErrorBanner
                    message={
                      localError ||
                      (importMutation.error instanceof Error
                        ? importMutation.error.message
                        : undefined)
                    }
                  />
                )}

                {/* Loading Preview */}
                {importMutation.isPending && !preview && (
                  <div className="flex items-center justify-center gap-2 py-6 text-sm text-fg-muted">
                    <RefreshCw className="h-4 w-4 animate-spin" />
                    <span>{t('import.previewLoading')}</span>
                  </div>
                )}

                {/* Preview Result */}
                {preview && (
                  <div className="space-y-3">
                    {/* Detected Extractors & File Errors */}
                    {preview.files.length > 0 && (
                      <div className="flex flex-wrap items-center gap-2">
                        {preview.files.map((f) => (
                          <div key={f.filename} className="inline-flex items-center gap-1.5 text-xs">
                            {f.extractorLabel && (
                              <Badge variant="accent">
                                {t('import.detectedExtractor')}: {f.extractorLabel}
                              </Badge>
                            )}
                            {f.errors.length > 0 && (
                              <Badge variant="negative" title={f.errors.join('\n')}>
                                {f.filename}: {f.errors[0]}
                              </Badge>
                            )}
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Extracted Items */}
                    {preview.items.length === 0 ? (
                      <EmptyState title={t('import.noItems')} />
                    ) : (
                      <div className="rounded-lg border border-border overflow-hidden">
                        {/* Desktop DataTable */}
                        <div className="hidden md:block">
                          <DataTable
                            data={preview.items}
                            columns={previewColumns}
                            getRowKey={(it) => `${it.filename}-${it.index}`}
                            compact
                          />
                        </div>

                        {/* Mobile Compact List */}
                        <div className="md:hidden divide-y divide-border">
                          {preview.items.map((it) => (
                            <div
                              key={`${it.filename}-${it.index}`}
                              className="flex items-center justify-between gap-2.5 p-3 text-xs"
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1.5">
                                  <TransactionBadge type={it.type} compact />
                                  <span className="text-fg-muted tabular-nums">
                                    {formatDate(it.date, locale, 'short')}
                                  </span>
                                  <Badge variant={it.duplicate ? 'default' : 'positive'}>
                                    {it.duplicate
                                      ? t('import.statusDuplicate')
                                      : t('import.statusNew')}
                                  </Badge>
                                </div>
                                <div className="font-medium text-fg truncate mt-1">
                                  {it.securityName || it.isin || '—'}
                                </div>
                              </div>
                              <div className="text-right shrink-0 tabular-nums">
                                <div className="font-semibold text-fg">
                                  {formatCurrency(it.amount, it.currency || currency, locale)}
                                </div>
                                {it.shares !== null && it.shares !== 0 && (
                                  <div className="text-[11px] text-fg-muted">
                                    {formatShares(it.shares, locale)} {t('instrument.shares')}
                                  </div>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </div>

          {/* Footer */}
          <div className="flex items-center justify-end gap-2 px-4 py-3 md:px-5 border-t border-border bg-surface-subtle/60 shrink-0">
            {committed ? (
              <Button variant="default" size="sm" onClick={() => onOpenChange(false)}>
                {t('import.close')}
              </Button>
            ) : (
              <>
                <Button variant="ghost" size="sm" onClick={() => onOpenChange(false)}>
                  {t('import.cancel')}
                </Button>
                <Button
                  variant="default"
                  size="sm"
                  disabled={importableCount === 0 || importMutation.isPending}
                  onClick={handleCommit}
                >
                  {/* Preview and commit share one mutation; only a real commit says "Importing…". */}
                  {importMutation.isPending && importMutation.variables?.dryRun === false
                    ? t('import.importing')
                    : t('import.importButton', { count: importableCount })}
                </Button>
              </>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
