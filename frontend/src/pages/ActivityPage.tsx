import { useMemo, useState } from 'react';
import { Check, Copy, Eye, FileCode2, Pencil, RotateCcw, Save, ShieldCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { IS_DEMO_MODE } from '@/api/client';
import type { AuditEntry, BackupItem } from '@/api/types';
import { Page, PageSection } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import type { DataTableColumn } from '@/components/ui/DataTable';
import { DetailFields, DetailSheet, RowSheet } from '@/components/ui/DetailSheet';
import { useRowSheet } from '@/hooks/useRowSheet';
import { ModalDialog } from '@/components/ui/Dialog';
import { MarkdownView } from '@/components/ui/MarkdownView';
import { Notice } from '@/components/ui/Notice';
import { PageTabs, TabPanel } from '@/components/ui/PageTabs';
import { PagedList } from '@/components/ui/PagedList';
import { ListSkeleton, MutationError, QueryState } from '@/components/ui/QueryState';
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
import { formatBytes, formatTimestamp } from '@/lib/format';

const SECTIONS = ['audit', 'backups', 'rules'] as const;
type ActivitySection = (typeof SECTIONS)[number];
type RulesViewMode = 'edit' | 'preview';

const LIST_SKELETON = <ListSkeleton rows={2} rowClassName="h-10" className="px-3.5 pb-4 md:px-5" />;
const auditKey = (e: AuditEntry) => `${e.timestamp}-${e.action}-${e.backupId ?? ''}`;

export function ActivityPage() {
  const { t } = useTranslation();
  const { locale, selectedFileId } = usePortfolio();
  const [section, setSection] = useState<ActivitySection>('audit');
  const backupSheet = useRowSheet<BackupItem>();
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
    rulesQuery.data !== undefined && (rulesQuery.data.custom === false || rulesQuery.data.source === 'default');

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

  // The change that triggered a pre-write snapshot names it in its audit entry.
  const triggerOf = (b: BackupItem) => auditQuery.data?.entries.find((e) => e.backupId === b.backupId) ?? null;

  const backupColumns: DataTableColumn<BackupItem>[] = [
    {
      id: 'createdAt',
      header: t('activity.timestamp'),
      cellClassName: 'tabular-nums text-fg-muted whitespace-nowrap text-xs',
      cell: (b) => formatTimestamp(b.createdAt, locale),
    },
    {
      id: 'backupId',
      header: t('activity.backupFile'),
      cellClassName: 'font-mono text-xs text-fg break-all',
      cell: (b) => b.backupId,
    },
    {
      id: 'trigger',
      header: t('activity.trigger'),
      cellClassName: 'text-xs text-fg-muted max-w-[320px]',
      cell: (b) => <span className="line-clamp-1">{triggerOf(b)?.summary ?? '—'}</span>,
    },
    {
      id: 'sizeBytes',
      header: t('activity.backupSize'),
      align: 'right',
      cellClassName: 'tabular-nums text-xs text-fg-muted whitespace-nowrap',
      cell: (b) => formatBytes(b.sizeBytes, locale),
    },
  ];

  const handleConfirmRestore = () => {
    if (!restoreTarget) return;
    restoreMutation.mutate(restoreTarget.backupId, {
      onSuccess: (res) => {
        setRestoreTarget(null);
        setRestoreNotice(
          t('activity.restoreSuccess', { restored: res.restoredBackupId, safety: res.preRestoreBackupId }),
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
    <Page>
      <PageHeader
        title={t('activity.title')}
        tabs={
          <PageTabs
            value={section}
            onValueChange={setSection}
            ariaLabel={t('activity.title')}
            tabs={[
              { value: 'audit', label: t('activity.tabAudit') },
              { value: 'backups', label: t('activity.tabBackups') },
              { value: 'rules', label: t('activity.tabRules') },
            ]}
          />
        }
      />

      {isReadOnly && (
        <Notice className="mx-3.5 my-2.5 md:mx-0 md:my-0">
          {IS_DEMO_MODE ? t('activity.demoBanner') : t('activity.readOnlyBanner')}
        </Notice>
      )}

      {restoreNotice && (
        <Notice tone="success" onDismiss={() => setRestoreNotice(null)} className="mx-3.5 my-2.5 md:mx-0 md:my-0">
          {restoreNotice}
        </Notice>
      )}

      <TabPanel index={SECTIONS.indexOf(section)}>
        {section === 'audit' && (
          <PageSection title={t('activity.tabAudit')} aside={auditQuery.data && String(auditQuery.data.entries.length)}>
            <QueryState query={auditQuery} loading={LIST_SKELETON} errorClassName="p-4">
              {(audit) => (
                <PagedList
                  rows={audit.entries}
                  columns={auditColumns}
                  getRowKey={auditKey}
                  rowType="display"
                  compact
                  borderedTop
                  emptyTitle={t('activity.auditEmpty')}
                  renderMobileRow={(entry) => ({
                    main: (
                      <div className="space-y-1 text-xs">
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
                          <div className="font-mono text-[11px] text-fg-subtle truncate">{entry.backupId}</div>
                        )}
                      </div>
                    ),
                  })}
                />
              )}
            </QueryState>
          </PageSection>
        )}

        {section === 'backups' && (
          <PageSection
            title={
              <CardTitle className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-accent" aria-hidden="true" />
                <span>{t('activity.tabBackups')}</span>
              </CardTitle>
            }
            aside={backupsQuery.data && String(backupsQuery.data.backups.length)}
          >
            <QueryState query={backupsQuery} loading={LIST_SKELETON} errorClassName="p-4">
              {(backups) => (
                <PagedList
                  rows={backups.backups}
                  columns={backupColumns}
                  getRowKey={(b) => b.backupId}
                  rowType="event"
                  onRowClick={backupSheet.open}
                  getRowAriaLabel={(b) => `${t('activity.backup')} ${formatTimestamp(b.createdAt, locale)}`}
                  compact
                  borderedTop
                  emptyTitle={t('activity.backupsEmpty')}
                  renderMobileRow={(b) => ({
                    main: (
                      <div className="text-xs">
                        <div className="text-sm text-fg tabular-nums">{formatTimestamp(b.createdAt, locale)}</div>
                        <div className="text-fg-muted truncate mt-0.5">
                          {triggerOf(b)?.summary ?? formatBytes(b.sizeBytes, locale)}
                        </div>
                        <div className="font-mono text-[11px] text-fg-subtle break-all mt-0.5">{b.backupId}</div>
                      </div>
                    ),
                  })}
                />
              )}
            </QueryState>
          </PageSection>
        )}

        {section === 'rules' && (
          <PageSection>
            <CardHeader className="md:pb-3">
              <div className="flex flex-wrap items-center gap-2">
                <CardTitle className="flex items-center gap-2">
                  <FileCode2 className="h-4 w-4 text-accent" aria-hidden="true" />
                  <span>{t('activity.tabRules')}</span>
                </CardTitle>
                {rulesQuery.data && (
                  <Badge variant={isStarterTemplate ? 'default' : 'accent'}>
                    {isStarterTemplate ? t('activity.rulesSourceDefault') : t('activity.rulesSourceCustom')}
                  </Badge>
                )}
                {hasUnsavedRules && <Badge variant="default">{t('activity.unsavedChanges')}</Badge>}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {!isReadOnly && (
                  <SegmentedControl
                    value={rulesMode}
                    onValueChange={setRulesMode}
                    ariaLabel={t('activity.tabRules')}
                    size="sm"
                    options={[
                      { value: 'preview', label: t('activity.previewMode'), icon: Eye },
                      { value: 'edit', label: t('activity.editMode'), icon: Pencil },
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
                    <span>{saveRulesMutation.isPending ? t('activity.savingRules') : t('activity.saveRules')}</span>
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
              {isStarterTemplate && <Notice tone="hint">{t('activity.starterTemplateHint')}</Notice>}
              {rulesSavedNotice && <Notice tone="success">{t('activity.rulesSaved')}</Notice>}
              <MutationError mutation={saveRulesMutation} />

              <QueryState query={rulesQuery} loading={<Skeleton className="h-64 w-full" />} errorClassName="">
                {() =>
                  !isReadOnly && rulesMode === 'edit' ? (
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
                  )
                }
              </QueryState>
            </CardContent>
          </PageSection>
        )}
      </TabPanel>

      <RowSheet sheet={backupSheet}>
        {(selectedBackup, open, close) => (
          <DetailSheet
            open={open && Boolean(selectedBackup)}
            onOpenChange={(next) => !next && close()}
            title={t('activity.backup')}
            subtitle={selectedBackup && formatTimestamp(selectedBackup.createdAt, locale)}
            actions={
              selectedBackup &&
              !isReadOnly && (
                <Button
                  variant="secondary"
                  disabled={isRestoring}
                  onClick={() => {
                    setRestoreNotice(null);
                    resetRestore();
                    setRestoreTarget(selectedBackup);
                    close();
                  }}
                >
                  <RotateCcw className="h-4 w-4" aria-hidden="true" />
                  <span>{t('activity.restore')}</span>
                </Button>
              )
            }
          >
            {selectedBackup && (
              <DetailFields
                fields={[
                  {
                    label: t('activity.backupFile'),
                    value: selectedBackup.backupId,
                    mono: true,
                    copy: selectedBackup.backupId,
                  },
                  { label: t('activity.timestamp'), value: formatTimestamp(selectedBackup.createdAt, locale) },
                  {
                    label: t('activity.trigger'),
                    value: triggerOf(selectedBackup)?.summary ?? t('activity.triggerUnknown'),
                  },
                  { label: t('activity.action'), value: triggerOf(selectedBackup)?.action, mono: true },
                  { label: t('activity.source'), value: triggerOf(selectedBackup)?.source },
                  { label: t('activity.backupSize'), value: formatBytes(selectedBackup.sizeBytes, locale) },
                  { label: 'SHA-256', value: selectedBackup.sha256, mono: true, copy: selectedBackup.sha256 },
                ]}
              />
            )}
          </DetailSheet>
        )}
      </RowSheet>

      <ModalDialog
        open={Boolean(restoreTarget)}
        onOpenChange={(open) => {
          if (!open && !restoreMutation.isPending) setRestoreTarget(null);
        }}
        title={t('activity.restoreDialogTitle')}
        description={t('activity.restoreDialogBody', { backupId: restoreTarget?.backupId ?? '' })}
        footer={
          <>
            <Button
              variant="ghost"
              size="sm"
              disabled={restoreMutation.isPending}
              onClick={() => setRestoreTarget(null)}
            >
              {t('import.cancel')}
            </Button>
            <Button variant="default" size="sm" disabled={restoreMutation.isPending} onClick={handleConfirmRestore}>
              {restoreMutation.isPending ? t('activity.restoring') : t('activity.restoreConfirm')}
            </Button>
          </>
        }
      >
        <MutationError mutation={restoreMutation} />
      </ModalDialog>
    </Page>
  );
}
