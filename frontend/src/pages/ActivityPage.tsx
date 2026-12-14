import { useMemo, useState } from "react";
import { History, RotateCcw, ShieldCheck } from "lucide-react";
import { useTranslation } from "react-i18next";
import { IS_DEMO_MODE } from "@/api/client";
import type { AuditEntry, AuditResponse, BackupItem } from "@/api/types";
import { Page, PageSection } from "@/components/layout/Page";
import { PageHeader } from "@/components/layout/PageHeader";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import type { DataTableColumn } from "@/components/ui/DataTable";
import {
  DetailFields,
  DetailSheet,
  RowSheet,
} from "@/components/ui/DetailSheet";
import { usePagedRows } from "@/hooks/usePagedRows";
import { useRowSheet } from "@/hooks/useRowSheet";
import { ModalDialog } from "@/components/ui/Dialog";
import { Notice } from "@/components/ui/Notice";
import { PageTabs, TabPanel } from "@/components/ui/PageTabs";
import { PagedList } from "@/components/ui/PagedList";
import {
  ListSkeleton,
  MutationError,
  QueryState,
} from "@/components/ui/QueryState";
import { usePortfolio } from "@/hooks/usePortfolioContext";
import {
  useBackupsQuery,
  useHealthQuery,
  useInfiniteAuditLogQuery,
  useRestoreBackupMutation,
  useWriteLockReason,
} from "@/hooks/useQueries";
import {
  auditSummary,
  changeAmount,
  changeLabel,
  valueLine,
} from "@/lib/auditText";
import { formatBytes, formatTimestamp } from "@/lib/format";

/** Channel id the backend records for REST writes without a source (AuditLogService); shown verbatim like `mcp`. */
const DEFAULT_AUDIT_SOURCE = "api";

const SECTIONS = ["audit", "backups"] as const;
type ActivitySection = (typeof SECTIONS)[number];

const LIST_SKELETON = (
  <ListSkeleton rows={2} rowClassName="h-10" className="px-3.5 pb-4 md:px-5" />
);
const auditKey = (e: AuditEntry) =>
  `${e.timestamp}-${e.action}-${e.backupId ?? ""}`;
const selectEntries = (page: AuditResponse) => page.entries;

/** Line diff of a text document (accounting rules), colored per line. */
function DiffView({ diff }: { diff: string }) {
  return (
    <pre className="mt-2 max-h-80 overflow-auto rounded-md border border-border p-2 font-mono text-[11px] leading-relaxed whitespace-pre-wrap break-words">
      {diff
        .replace(/\n$/, "")
        .split("\n")
        .map((line, i) => (
          <div
            key={i}
            className={
              line.startsWith("+ ")
                ? "text-positive"
                : line.startsWith("- ")
                  ? "text-negative"
                  : "text-fg-muted"
            }
          >
            {line || " "}
          </div>
        ))}
    </pre>
  );
}

export function ActivityPage() {
  const { t } = useTranslation();
  const { locale } = usePortfolio();
  const [section, setSection] = useState<ActivitySection>("audit");
  const backupSheet = useRowSheet<BackupItem>();
  const auditSheet = useRowSheet<AuditEntry>();
  const [restoreTarget, setRestoreTarget] = useState<BackupItem | null>(null);
  const [restoreNotice, setRestoreNotice] = useState<string | null>(null);

  const healthQuery = useHealthQuery();
  const auditQuery = useInfiniteAuditLogQuery();
  const {
    rows: auditEntries,
    firstPage: auditFirstPage,
    pagination: auditPagination,
  } = usePagedRows(auditQuery, selectEntries);
  const backupsQuery = useBackupsQuery();
  const { refetch: refetchAudit } = auditQuery;
  const { refetch: refetchBackups } = backupsQuery;
  // Agents and other tabs write too: a tab switch shows the current state.
  const showSection = (next: ActivitySection) => {
    setSection(next);
    void (next === "audit" ? refetchAudit() : refetchBackups());
  };
  const restoreMutation = useRestoreBackupMutation();
  const { isPending: isRestoring, reset: resetRestore } = restoreMutation;

  const isReadOnly = IS_DEMO_MODE || Boolean(healthQuery.data?.readOnly);
  const writeLock = useWriteLockReason();

  const auditColumns = useMemo<DataTableColumn<AuditEntry>[]>(
    () => [
      {
        id: "timestamp",
        header: t("activity.timestamp"),
        cellClassName: "tabular-nums text-fg-muted whitespace-nowrap text-xs",
        cell: (entry) => formatTimestamp(entry.timestamp, locale),
      },
      {
        id: "source",
        header: t("activity.source"),
        cellClassName: "whitespace-nowrap",
        cell: (entry) => (
          <Badge variant="accent">{entry.source || DEFAULT_AUDIT_SOURCE}</Badge>
        ),
      },
      {
        id: "summary",
        header: t("activity.summary"),
        cellClassName: "text-fg",
        cell: (entry) => (
          <span className="line-clamp-2 text-xs">{auditSummary(entry, t)}</span>
        ),
      },
      {
        id: "changes",
        header: t("activity.changes"),
        align: "right",
        cellClassName: "tabular-nums whitespace-nowrap text-xs text-fg-muted",
        cell: (entry) => entry.changes?.length || "—",
      },
    ],
    [t, locale],
  );

  // The change that triggered a pre-write snapshot names it in its audit entry.
  const triggerOf = (b: BackupItem) => b.trigger ?? null;
  const triggerText = (b: BackupItem) => {
    const entry = triggerOf(b);
    return entry ? auditSummary(entry, t) : null;
  };

  const backupColumns: DataTableColumn<BackupItem>[] = [
    {
      id: "createdAt",
      header: t("activity.timestamp"),
      cellClassName: "tabular-nums text-fg-muted whitespace-nowrap text-xs",
      cell: (b) => formatTimestamp(b.createdAt, locale),
    },
    {
      id: "backupId",
      header: t("activity.backupFile"),
      cellClassName: "font-mono text-xs text-fg break-all",
      cell: (b) => b.backupId,
    },
    {
      id: "trigger",
      header: t("activity.trigger"),
      cellClassName: "text-xs text-fg-muted max-w-[320px]",
      cell: (b) => (
        <span className="line-clamp-1">{triggerText(b) ?? "—"}</span>
      ),
    },
    {
      id: "sizeBytes",
      header: t("activity.backupSize"),
      align: "right",
      cellClassName: "tabular-nums text-xs text-fg-muted whitespace-nowrap",
      cell: (b) => formatBytes(b.sizeBytes, locale),
    },
  ];

  const handleConfirmRestore = () => {
    if (!restoreTarget) return;
    restoreMutation.mutate(restoreTarget.backupId, {
      onSuccess: (res) => {
        setRestoreTarget(null);
        setRestoreNotice(
          t("activity.restoreSuccess", {
            restored: res.restoredBackupId,
            safety: res.preRestoreBackupId,
          }),
        );
      },
    });
  };

  return (
    <Page>
      <PageHeader
        title={t("activity.title")}
        tabs={
          <PageTabs
            value={section}
            onValueChange={showSection}
            ariaLabel={t("activity.title")}
            tabs={[
              {
                value: "audit",
                label: t("activity.tabAudit"),
                icon: History,
                count: auditFirstPage?.totalCount,
              },
              {
                value: "backups",
                label: t("activity.tabBackups"),
                icon: ShieldCheck,
                count: backupsQuery.data?.backups.length,
              },
            ]}
          />
        }
      />

      {isReadOnly && (
        <Notice className="mx-3.5 my-2.5 md:mx-0 md:my-0">
          {IS_DEMO_MODE
            ? t("activity.demoBanner")
            : t("activity.readOnlyBanner")}
        </Notice>
      )}

      {restoreNotice && (
        <Notice
          tone="success"
          onDismiss={() => setRestoreNotice(null)}
          className="mx-3.5 my-2.5 md:mx-0 md:my-0"
        >
          {restoreNotice}
        </Notice>
      )}

      <TabPanel index={SECTIONS.indexOf(section)}>
        {section === "audit" && (
          <PageSection>
            <QueryState
              query={auditQuery}
              loading={LIST_SKELETON}
              errorClassName="p-4"
            >
              {() => (
                <PagedList
                  rows={auditEntries}
                  pagination={auditPagination}
                  columns={auditColumns}
                  getRowKey={auditKey}
                  rowType="event"
                  onRowClick={auditSheet.open}
                  getRowAriaLabel={(entry) =>
                    `${auditSummary(entry, t)}, ${formatTimestamp(entry.timestamp, locale)}`
                  }
                  compact
                  emptyTitle={t("activity.auditEmpty")}
                  renderMobileRow={(entry) => ({
                    main: (
                      <div className="space-y-1 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <Badge variant="accent">
                            {entry.source || DEFAULT_AUDIT_SOURCE}
                          </Badge>
                          <span className="text-fg-muted tabular-nums shrink-0">
                            {formatTimestamp(entry.timestamp, locale)}
                          </span>
                        </div>
                        <div className="text-sm text-fg line-clamp-2">
                          {auditSummary(entry, t)}
                        </div>
                      </div>
                    ),
                  })}
                />
              )}
            </QueryState>
          </PageSection>
        )}

        {section === "backups" && (
          <PageSection>
            <QueryState
              query={backupsQuery}
              loading={LIST_SKELETON}
              errorClassName="p-4"
            >
              {(backups) => (
                <PagedList
                  rows={backups.backups}
                  columns={backupColumns}
                  getRowKey={(b) => b.backupId}
                  rowType="event"
                  onRowClick={backupSheet.open}
                  getRowAriaLabel={(b) =>
                    `${t("activity.backup")} ${formatTimestamp(b.createdAt, locale)}`
                  }
                  compact
                  emptyTitle={t("activity.backupsEmpty")}
                  renderMobileRow={(b) => ({
                    main: (
                      <div className="text-xs">
                        <div className="text-sm text-fg tabular-nums">
                          {formatTimestamp(b.createdAt, locale)}
                        </div>
                        <div className="text-fg-muted truncate mt-0.5">
                          {triggerText(b) ?? formatBytes(b.sizeBytes, locale)}
                        </div>
                        <div className="font-mono text-[11px] text-fg-subtle break-all mt-0.5">
                          {b.backupId}
                        </div>
                      </div>
                    ),
                  })}
                />
              )}
            </QueryState>
          </PageSection>
        )}
      </TabPanel>

      <RowSheet sheet={auditSheet}>
        {(entry, open, close) => (
          <DetailSheet
            open={open && Boolean(entry)}
            onOpenChange={(next) => !next && close()}
            title={
              entry && entry.changes?.length === 1
                ? changeLabel(entry.changes[0], t)
                : t("activity.entry")
            }
            subtitle={entry && formatTimestamp(entry.timestamp, locale)}
          >
            {entry && (
              <>
                <DetailFields
                  fields={[
                    {
                      label: t("activity.source"),
                      value: entry.source || "api",
                    },
                    {
                      label: t("activity.summary"),
                      value:
                        (entry.changes?.length ?? 0) > 1
                          ? auditSummary(entry, t)
                          : null,
                    },
                    {
                      label: t("activity.action"),
                      value: entry.action,
                      mono: true,
                    },
                    {
                      label: t("activity.backup"),
                      value: entry.backupId,
                      mono: true,
                      copy: entry.backupId ?? undefined,
                    },
                  ]}
                />
                {entry.changes && entry.changes.length > 0 ? (
                  <section className="mt-4">
                    <h3 className="text-xs font-medium text-fg-muted pb-1">
                      {t("activity.changes")} ({entry.changes.length})
                    </h3>
                    <ul className="divide-y divide-border">
                      {entry.changes.map((c, i) => (
                        <li
                          key={i}
                          className="flex items-baseline justify-between gap-4 py-2 text-sm"
                        >
                          <div className="min-w-0">
                            <div className="text-fg">{changeLabel(c, t)}</div>
                            {c.target && (
                              <div className="text-xs text-fg-muted break-words">
                                {c.target}
                              </div>
                            )}
                            {c.values.map((v) => (
                              <div
                                key={v.field}
                                className="text-xs text-fg-muted break-words"
                              >
                                {valueLine(v, t)}
                              </div>
                            ))}
                            {c.diff && <DiffView diff={c.diff} />}
                          </div>
                          <span className="shrink-0 text-xs text-fg-muted tabular-nums">
                            {changeAmount(c, t)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </section>
                ) : (
                  <p className="mt-4 text-sm text-fg break-words">
                    {entry.summary}
                  </p>
                )}
              </>
            )}
          </DetailSheet>
        )}
      </RowSheet>

      <RowSheet sheet={backupSheet}>
        {(selectedBackup, open, close) => (
          <DetailSheet
            open={open && Boolean(selectedBackup)}
            onOpenChange={(next) => !next && close()}
            title={t("activity.backup")}
            subtitle={
              selectedBackup &&
              formatTimestamp(selectedBackup.createdAt, locale)
            }
            actions={
              selectedBackup && (
                <Button
                  variant="secondary"
                  disabled={isReadOnly || isRestoring}
                  title={writeLock}
                  onClick={() => {
                    setRestoreNotice(null);
                    resetRestore();
                    setRestoreTarget(selectedBackup);
                    close();
                  }}
                >
                  <RotateCcw className="h-4 w-4" aria-hidden="true" />
                  <span>{t("activity.restore")}</span>
                </Button>
              )
            }
          >
            {selectedBackup && (
              <DetailFields
                fields={[
                  {
                    label: t("activity.backupFile"),
                    value: selectedBackup.backupId,
                    mono: true,
                    copy: selectedBackup.backupId,
                  },
                  {
                    label: t("activity.timestamp"),
                    value: formatTimestamp(selectedBackup.createdAt, locale),
                  },
                  {
                    label: t("activity.trigger"),
                    value:
                      triggerText(selectedBackup) ??
                      t("activity.triggerUnknown"),
                  },
                  {
                    label: t("activity.action"),
                    value: triggerOf(selectedBackup)?.action,
                    mono: true,
                  },
                  {
                    label: t("activity.source"),
                    value: triggerOf(selectedBackup)?.source,
                  },
                  {
                    label: t("activity.backupSize"),
                    value: formatBytes(selectedBackup.sizeBytes, locale),
                  },
                  {
                    label: "SHA-256",
                    value: selectedBackup.sha256,
                    mono: true,
                    copy: selectedBackup.sha256,
                  },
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
        title={t("activity.restoreDialogTitle")}
        description={t("activity.restoreDialogBody", {
          backupId: restoreTarget?.backupId ?? "",
        })}
        footer={
          <>
            <Button
              variant="ghost"
              size="sm"
              disabled={restoreMutation.isPending}
              onClick={() => setRestoreTarget(null)}
            >
              {t("import.cancel")}
            </Button>
            <Button
              variant="default"
              size="sm"
              busy={restoreMutation.isPending}
              onClick={handleConfirmRestore}
            >
              {restoreMutation.isPending
                ? t("activity.restoring")
                : t("activity.restoreConfirm")}
            </Button>
          </>
        }
      >
        <MutationError mutation={restoreMutation} />
      </ModalDialog>
    </Page>
  );
}
