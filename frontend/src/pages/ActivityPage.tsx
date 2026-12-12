import { useMemo, useState } from 'react';
import { History, RotateCcw, ShieldCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { IS_DEMO_MODE } from '@/api/client';
import type { AuditEntry, BackupItem } from '@/api/types';
import { Page, PageSection } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import type { DataTableColumn } from '@/components/ui/DataTable';
import { DetailFields, DetailSheet, RowSheet } from '@/components/ui/DetailSheet';
import { useRowSheet } from '@/hooks/useRowSheet';
import { ModalDialog } from '@/components/ui/Dialog';
import { Notice } from '@/components/ui/Notice';
import { PageTabs, TabPanel } from '@/components/ui/PageTabs';
import { PagedList } from '@/components/ui/PagedList';
import { ListSkeleton, MutationError, QueryState } from '@/components/ui/QueryState';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import {
  useAuditLogQuery,
  useBackupsQuery,
  useHealthQuery,
  useRestoreBackupMutation,
} from '@/hooks/useQueries';
import { formatBytes, formatTimestamp } from '@/lib/format';

const SECTIONS = ['audit', 'backups'] as const;
type ActivitySection = (typeof SECTIONS)[number];

const LIST_SKELETON = <ListSkeleton rows={2} rowClassName="h-10" className="px-3.5 pb-4 md:px-5" />;
const auditKey = (e: AuditEntry) => `${e.timestamp}-${e.action}-${e.backupId ?? ''}`;

export function ActivityPage() {
  const { t } = useTranslation();
  const { locale } = usePortfolio();
  const [section, setSection] = useState<ActivitySection>('audit');
  const backupSheet = useRowSheet<BackupItem>();
  const [restoreTarget, setRestoreTarget] = useState<BackupItem | null>(null);
  const [restoreNotice, setRestoreNotice] = useState<string | null>(null);

  const healthQuery = useHealthQuery();
  const auditQuery = useAuditLogQuery(50);
  const backupsQuery = useBackupsQuery();
  const restoreMutation = useRestoreBackupMutation();
  const { isPending: isRestoring, reset: resetRestore } = restoreMutation;

  const isReadOnly = IS_DEMO_MODE || Boolean(healthQuery.data?.readOnly);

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
              { value: 'audit', label: t('activity.tabAudit'), icon: History, count: auditQuery.data?.entries.length },
              {
                value: 'backups',
                label: t('activity.tabBackups'),
                icon: ShieldCheck,
                count: backupsQuery.data?.backups.length,
              },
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
          <PageSection>
            <QueryState query={auditQuery} loading={LIST_SKELETON} errorClassName="p-4">
              {(audit) => (
                <PagedList
                  rows={audit.entries}
                  columns={auditColumns}
                  getRowKey={auditKey}
                  rowType="display"
                  compact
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
          <PageSection>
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
            <Button variant="default" size="sm" busy={restoreMutation.isPending} onClick={handleConfirmRestore}>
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
