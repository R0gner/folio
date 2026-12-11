import { useMemo, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import {
  Check,
  CheckCircle2,
  Copy,
  FileCode2,
  History,
  Info,
  RotateCcw,
  Save,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { IS_DEMO_MODE } from '@/api/client';
import type { AuditEntry, BackupItem } from '@/api/types';
import { EmptyState, ErrorBanner } from '@/components/domain/StateFeedback';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { DataTable, type DataTableColumn } from '@/components/ui/DataTable';
import { MarkdownView } from '@/components/ui/MarkdownView';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { Skeleton } from '@/components/ui/Skeleton';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import {
  useAccountingRulesQuery,
  useAuditLogQuery,
  useBackupsQuery,
  useHealthQuery,
  useRestoreBackupMutation,
  useSaveAccountingRulesMutation,
} from '@/hooks/useQueries';

type ActivitySection = 'audit' | 'backups' | 'rules';
type RulesViewMode = 'edit' | 'preview';

function formatTimestamp(iso: string, locale: 'en' | 'de'): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return new Intl.DateTimeFormat(locale === 'de' ? 'de-DE' : 'en-US', {
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(parsed);
}

function formatBytes(bytes: number, locale: 'en' | 'de'): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—';
  const intl = locale === 'de' ? 'de-DE' : 'en-US';
  if (bytes >= 1_048_576) {
    return `${new Intl.NumberFormat(intl, { maximumFractionDigits: 1 }).format(bytes / 1_048_576)} MB`;
  }
  if (bytes >= 1024) {
    return `${new Intl.NumberFormat(intl, { maximumFractionDigits: 1 }).format(bytes / 1024)} KB`;
  }
  return `${bytes} B`;
}

export function ActivityPage() {
  const { t } = useTranslation();
  const { locale, selectedFileId } = usePortfolio();
  const [section, setSection] = useState<ActivitySection>('audit');
  const [restoreTarget, setRestoreTarget] = useState<BackupItem | null>(null);
  const [restoreNotice, setRestoreNotice] = useState<string | null>(null);
  const [copiedRules, setCopiedRules] = useState(false);
  const [rulesMode, setRulesMode] = useState<RulesViewMode>('preview');
  const [rulesDraft, setRulesDraft] = useState<string | null>(null);
  const [rulesSavedNotice, setRulesSavedNotice] = useState(false);

  const healthQuery = useHealthQuery();
  const auditQuery = useAuditLogQuery(50);
  const backupsQuery = useBackupsQuery();
  const rulesQuery = useAccountingRulesQuery();
  const restoreMutation = useRestoreBackupMutation();
  const { isPending: isRestoring, reset: resetRestore } = restoreMutation;
  const saveRulesMutation = useSaveAccountingRulesMutation();

  const isReadOnly = IS_DEMO_MODE || Boolean(healthQuery.data?.readOnly);
  const serverRulesContent = rulesQuery.data?.content ?? rulesQuery.data?.markdown ?? '';
  const activeRulesText = rulesDraft !== null ? rulesDraft : serverRulesContent;
  const hasUnsavedRules = rulesDraft !== null && rulesDraft !== serverRulesContent;
  const isStarterTemplate =
    rulesQuery.data !== undefined &&
    (rulesQuery.data.custom === false || rulesQuery.data.source === 'default');

  const auditColumns = useMemo<DataTableColumn<AuditEntry>[]>(
    () => [
      {
        id: 'timestamp',
        header: t('activity.timestamp'),
        cellClassName: 'tabular-nums text-fg-muted whitespace-nowrap text-xs',
        cell: (entry) => formatTimestamp(entry.timestamp, locale),
      },
      {
        id: 'source',
        header: t('activity.source'),
        cellClassName: 'whitespace-nowrap',
        cell: (entry) => <Badge variant="accent">{entry.source || 'api'}</Badge>,
      },
      {
        id: 'action',
        header: t('activity.action'),
        cellClassName: 'whitespace-nowrap',
        cell: (entry) => (
          <Badge variant="default" className="font-mono text-[11px]">
            {entry.action}
          </Badge>
        ),
      },
      {
        id: 'summary',
        header: t('activity.summary'),
        cellClassName: 'text-fg max-w-[360px]',
        cell: (entry) => <span className="line-clamp-2 text-xs">{entry.summary}</span>,
      },
      {
        id: 'backupId',
        header: t('activity.backup'),
        align: 'right',
        cellClassName: 'whitespace-nowrap text-xs font-mono text-fg-muted',
        cell: (entry) => entry.backupId || '—',
      },
    ],
    [t, locale],
  );

  const backupColumns = useMemo<DataTableColumn<BackupItem>[]>(
    () => [
      {
        id: 'createdAt',
        header: t('activity.timestamp'),
        cellClassName: 'tabular-nums text-fg-muted whitespace-nowrap text-xs',
        cell: (b) => formatTimestamp(b.createdAt, locale),
      },
      {
        id: 'backupId',
        header: t('activity.backupFile'),
        cellClassName: 'font-mono text-xs text-fg max-w-[280px] truncate',
        cell: (b) => b.backupId,
      },
      {
        id: 'sizeBytes',
        header: t('activity.backupSize'),
        align: 'right',
        cellClassName: 'tabular-nums text-xs text-fg-muted whitespace-nowrap',
        cell: (b) => formatBytes(b.sizeBytes, locale),
      },
      {
        id: 'actions',
        header: '',
        align: 'right',
        cellClassName: 'whitespace-nowrap',
        cell: (b) => (
          <Button
            variant="secondary"
            size="sm"
            disabled={isReadOnly || isRestoring}
            onClick={() => {
              setRestoreNotice(null);
              resetRestore();
              setRestoreTarget(b);
            }}
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t('activity.restore')}</span>
          </Button>
        ),
      },
    ],
    [t, locale, isReadOnly, isRestoring, resetRestore],
  );

  const handleConfirmRestore = () => {
    if (!restoreTarget) return;
    const targetId = restoreTarget.backupId;
    restoreMutation.mutate(targetId, {
      onSuccess: (res) => {
        setRestoreTarget(null);
        setRestoreNotice(
          t('activity.restoreSuccess', {
            restored: res.restoredBackupId,
            safety: res.preRestoreBackupId,
          }),
        );
      },
    });
  };

  const handleCopyRules = async () => {
    if (!activeRulesText) return;
    try {
      await navigator.clipboard.writeText(activeRulesText);
      setCopiedRules(true);
      setTimeout(() => setCopiedRules(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleSaveRules = () => {
    if (isReadOnly || !hasUnsavedRules) return;
    setRulesSavedNotice(false);
    saveRulesMutation.mutate(
      { content: activeRulesText, scope: 'file' },
      {
        onSuccess: () => {
          setRulesDraft(null);
          setRulesSavedNotice(true);
          setTimeout(() => setRulesSavedNotice(false), 4000);
        },
      },
    );
  };

  return (
    <div className="space-y-0 md:space-y-5">
      {/* Page Title & Tab Switcher */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5 px-3.5 py-2.5 md:p-0 border-b border-border md:border-none bg-surface md:bg-transparent">
        <h1 className="hidden md:flex items-center gap-2 text-xl font-semibold tracking-tight text-fg">
          <History className="h-5 w-5 text-accent" aria-hidden="true" />
          <span>{t('activity.title')}</span>
        </h1>
        <SegmentedControl
          value={section}
          onValueChange={setSection}
          ariaLabel={t('activity.title')}
          options={[
            { value: 'audit', label: t('activity.tabAudit') },
            { value: 'backups', label: t('activity.tabBackups') },
            { value: 'rules', label: t('activity.tabRules') },
          ]}
        />
      </div>

      {/* Demo / Read-Only Info Banner */}
      {isReadOnly && (
        <div className="mx-3.5 my-2.5 md:mx-0 md:my-0 flex items-center gap-2.5 rounded-lg border border-border bg-surface-subtle px-3.5 py-2.5 text-xs text-fg-muted">
          <Info className="h-4 w-4 text-accent shrink-0" aria-hidden="true" />
          <span>
            {IS_DEMO_MODE ? t('activity.demoBanner') : t('activity.readOnlyBanner')}
          </span>
        </div>
      )}

      {/* Restore Success Banner */}
      {restoreNotice && (
        <div className="mx-3.5 my-2.5 md:mx-0 md:my-0 flex items-center justify-between gap-2.5 rounded-lg border border-positive/30 bg-positive/10 px-3.5 py-2.5 text-xs text-positive">
          <div className="flex items-center gap-2 min-w-0">
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="truncate">{restoreNotice}</span>
          </div>
          <Button
            variant="ghost"
            size="iconSm"
            aria-label="Close"
            onClick={() => setRestoreNotice(null)}
          >
            <X className="h-3.5 w-3.5" />
          </Button>
        </div>
      )}

      {/* Audit Log Tab */}
      {section === 'audit' && (
        <Card bleed className="border-t-0 md:border-t overflow-hidden">
          <CardHeader className="px-3.5 py-3 md:px-5 md:py-3.5">
            <CardTitle>{t('activity.tabAudit')}</CardTitle>
            {auditQuery.data && (
              <span className="text-xs text-fg-muted tabular-nums">
                {auditQuery.data.entries.length}
              </span>
            )}
          </CardHeader>
          <CardContent className="px-0 pb-1 md:px-0 md:pb-0">
            {auditQuery.isError ? (
              <div className="p-4">
                <ErrorBanner
                  message={
                    auditQuery.error instanceof Error ? auditQuery.error.message : undefined
                  }
                  onRetry={() => void auditQuery.refetch()}
                />
              </div>
            ) : auditQuery.isPending ? (
              <div className="space-y-2 px-3.5 pb-4 md:px-5">
                <Skeleton className="h-10 w-full" />
                <Skeleton className="h-10 w-full" />
              </div>
            ) : !auditQuery.data || auditQuery.data.entries.length === 0 ? (
              <EmptyState title={t('activity.auditEmpty')} />
            ) : (
              <>
                <div className="hidden md:block">
                  <DataTable
                    data={auditQuery.data.entries}
                    columns={auditColumns}
                    getRowKey={(e) => `${e.timestamp}-${e.action}-${e.backupId ?? ''}`}
                    compact
                    borderedTop
                  />
                </div>
                <div className="md:hidden divide-y divide-border border-t border-border">
                  {auditQuery.data.entries.map((entry) => (
                    <div
                      key={`${entry.timestamp}-${entry.action}-${entry.backupId ?? ''}`}
                      className="px-3.5 py-2.5 space-y-1 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <Badge variant="accent">{entry.source || 'api'}</Badge>
                          <Badge variant="default" className="font-mono text-[10px]">
                            {entry.action}
                          </Badge>
                        </div>
                        <span className="text-fg-muted tabular-nums shrink-0">
                          {formatTimestamp(entry.timestamp, locale)}
                        </span>
                      </div>
                      <div className="text-fg">{entry.summary}</div>
                      {entry.backupId && (
                        <div className="font-mono text-[11px] text-fg-subtle truncate">
                          {entry.backupId}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </>
            )}
          </CardContent>
        </Card>
      )}

      {/* Backups Tab */}
      {section === 'backups' && (
        <Card bleed className="border-t-0 md:border-t overflow-hidden">
          <CardHeader className="px-3.5 py-3 md:px-5 md:py-3.5">
            <CardTitle className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-accent" aria-hidden="true" />
              <span>{t('activity.tabBackups')}</span>
            </CardTitle>
            {backupsQuery.data && (
              <span className="text-xs text-fg-muted tabular-nums">
                {backupsQuery.data.backups.length}
              </span>
            )}
          </CardHeader>
          <CardContent className="px-0 pb-1 md:px-0 md:pb-0">
            {backupsQuery.isError ? (
              <div className="p-4">
                <ErrorBanner
                  message={
                    backupsQuery.error instanceof Error ? backupsQuery.error.message : undefined
                  }
                  onRetry={() => void backupsQuery.refetch()}
                />
              </div>
            ) : backupsQuery.isPending ? (
              <div className="space-y-2 px-3.5 pb-4 md:px-5">
                <Skeleton className="h-10 w-full" />
                <Skeleton className="h-10 w-full" />
              </div>
            ) : !backupsQuery.data || backupsQuery.data.backups.length === 0 ? (
              <EmptyState title={t('activity.backupsEmpty')} />
            ) : (
              <>
                <div className="hidden md:block">
                  <DataTable
                    data={backupsQuery.data.backups}
                    columns={backupColumns}
                    getRowKey={(b) => b.backupId}
                    compact
                    borderedTop
                  />
                </div>
                <div className="md:hidden divide-y divide-border border-t border-border">
                  {backupsQuery.data.backups.map((b) => (
                    <div
                      key={b.backupId}
                      className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="font-mono text-fg truncate">{b.backupId}</div>
                        <div className="text-fg-muted tabular-nums mt-0.5">
                          {formatTimestamp(b.createdAt, locale)} · {formatBytes(b.sizeBytes, locale)}
                        </div>
                      </div>
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={isReadOnly || restoreMutation.isPending}
                        onClick={() => {
                          setRestoreNotice(null);
                          restoreMutation.reset();
                          setRestoreTarget(b);
                        }}
                      >
                        <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{t('activity.restore')}</span>
                      </Button>
                    </div>
                  ))}
                </div>
              </>
            )}
          </CardContent>
        </Card>
      )}

      {/* Accounting Rules Tab */}
      {section === 'rules' && (
        <Card bleed className="border-t-0 md:border-t overflow-hidden">
          <CardHeader className="px-3.5 py-3 md:px-5 md:py-3.5">
            <div className="flex flex-wrap items-center gap-2">
              <CardTitle className="flex items-center gap-2">
                <FileCode2 className="h-4 w-4 text-accent" aria-hidden="true" />
                <span>{t('activity.tabRules')}</span>
              </CardTitle>
              {rulesQuery.data && (
                <Badge variant={isStarterTemplate ? 'default' : 'accent'}>
                  {isStarterTemplate
                    ? t('activity.rulesSourceDefault')
                    : t('activity.rulesSourceCustom')}
                </Badge>
              )}
              {hasUnsavedRules && (
                <Badge variant="default">{t('activity.unsavedChanges')}</Badge>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {!isReadOnly && (
                <SegmentedControl
                  value={rulesMode}
                  onValueChange={setRulesMode}
                  ariaLabel={t('activity.tabRules')}
                  size="sm"
                  options={[
                    { value: 'edit', label: t('activity.editMode') },
                    { value: 'preview', label: t('activity.previewMode') },
                  ]}
                />
              )}
              {!isReadOnly && hasUnsavedRules && (
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={saveRulesMutation.isPending}
                  onClick={() => {
                    setRulesDraft(null);
                    saveRulesMutation.reset();
                  }}
                >
                  {t('activity.discardChanges')}
                </Button>
              )}
              {!isReadOnly && (
                <Button
                  variant="default"
                  size="sm"
                  disabled={!hasUnsavedRules || saveRulesMutation.isPending}
                  onClick={handleSaveRules}
                >
                  <Save className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>
                    {saveRulesMutation.isPending
                      ? t('activity.savingRules')
                      : t('activity.saveRules')}
                  </span>
                </Button>
              )}
              <Button
                variant="secondary"
                size="sm"
                disabled={!activeRulesText}
                onClick={() => void handleCopyRules()}
              >
                {copiedRules ? (
                  <Check className="h-3.5 w-3.5 text-positive" aria-hidden="true" />
                ) : (
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>{copiedRules ? t('activity.copied') : t('activity.copyRules')}</span>
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="text-xs text-fg-muted">
              {t('activity.rulesPathHint', { fileId: selectedFileId ?? 'portfolio' })}
            </p>

            {isStarterTemplate && (
              <div className="flex items-start gap-2.5 rounded-lg border border-accent/25 bg-accent/8 px-3.5 py-2.5 text-xs text-fg">
                <Sparkles className="h-4 w-4 text-accent shrink-0 mt-0.5" aria-hidden="true" />
                <span className="leading-relaxed">{t('activity.starterTemplateHint')}</span>
              </div>
            )}

            {rulesSavedNotice && (
              <div className="flex items-center gap-2 rounded-lg border border-positive/30 bg-positive/10 px-3.5 py-2 text-xs text-positive">
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{t('activity.rulesSaved')}</span>
              </div>
            )}

            {saveRulesMutation.isError && (
              <ErrorBanner
                message={
                  saveRulesMutation.error instanceof Error
                    ? saveRulesMutation.error.message
                    : undefined
                }
              />
            )}

            {rulesQuery.isError ? (
              <ErrorBanner
                message={rulesQuery.error instanceof Error ? rulesQuery.error.message : undefined}
                onRetry={() => void rulesQuery.refetch()}
              />
            ) : rulesQuery.isPending ? (
              <Skeleton className="h-64 w-full" />
            ) : !isReadOnly && rulesMode === 'edit' ? (
              <textarea
                value={activeRulesText}
                onChange={(e) => {
                  setRulesDraft(e.target.value);
                  if (rulesSavedNotice) setRulesSavedNotice(false);
                }}
                aria-label={t('activity.tabRules')}
                placeholder={t('activity.rulesEditorPlaceholder')}
                spellCheck={false}
                className="w-full h-[55dvh] min-h-[340px] md:h-[calc(100dvh-18.5rem)] md:min-h-[460px] rounded-lg border border-border bg-bg p-3.5 md:p-4 text-xs font-mono text-fg placeholder:text-fg-subtle leading-relaxed focus:outline-none focus-visible:ring-1 focus-visible:ring-accent resize-y"
              />
            ) : (
              <MarkdownView content={activeRulesText} />
            )}
          </CardContent>
        </Card>
      )}

      {/* Restore Confirmation Dialog */}
      <Dialog.Root
        open={Boolean(restoreTarget)}
        onOpenChange={(open) => {
          if (!open && !restoreMutation.isPending) {
            setRestoreTarget(null);
          }
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs" />
          <Dialog.Content className="fixed inset-x-4 top-1/2 -translate-y-1/2 sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2 z-50 w-auto sm:w-full sm:max-w-md rounded-xl border border-border bg-surface p-5 shadow-2xl space-y-4 focus:outline-none">
            <div className="flex items-start justify-between gap-3">
              <Dialog.Title className="text-base font-semibold text-fg">
                {t('activity.restoreDialogTitle')}
              </Dialog.Title>
              <Dialog.Close asChild>
                <Button variant="ghost" size="iconSm" aria-label="Close">
                  <X className="h-4 w-4" />
                </Button>
              </Dialog.Close>
            </div>
            <Dialog.Description className="text-sm text-fg-muted leading-relaxed">
              {t('activity.restoreDialogBody', { backupId: restoreTarget?.backupId ?? '' })}
            </Dialog.Description>
            {restoreMutation.isError && (
              <ErrorBanner
                message={
                  restoreMutation.error instanceof Error ? restoreMutation.error.message : undefined
                }
              />
            )}
            <div className="flex items-center justify-end gap-2 pt-1">
              <Button
                variant="ghost"
                size="sm"
                disabled={restoreMutation.isPending}
                onClick={() => setRestoreTarget(null)}
              >
                {t('import.cancel')}
              </Button>
              <Button
                variant="default"
                size="sm"
                disabled={restoreMutation.isPending}
                onClick={handleConfirmRestore}
              >
                {restoreMutation.isPending
                  ? t('activity.restoring')
                  : t('activity.restoreConfirm')}
              </Button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}
