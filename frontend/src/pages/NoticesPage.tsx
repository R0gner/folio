import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowRight, Check, CircleAlert, CircleCheck, CirclePause, TriangleAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import type { ErrorLogEntry, FolioNotice } from '@/api/types';
import { FileUnlockForm } from '@/components/domain/FileUnlock';
import { Page, PageSection } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/Button';
import type { DataTableColumn } from '@/components/ui/DataTable';
import { DetailFields, DetailSheet, RowSheet } from '@/components/ui/DetailSheet';
import { ErrorDetail } from '@/components/ui/ErrorDetail';
import { PageTabs, TabPanel } from '@/components/ui/PageTabs';
import { PagedList } from '@/components/ui/PagedList';
import { ListSkeleton, MutationError, QueryState } from '@/components/ui/QueryState';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import {
  useCanWrite,
  useLockedFiles,
  useNoticesQuery,
  useResolveErrorMutation,
  useSetQuoteFeedMutation,
  useWriteLockReason,
} from '@/hooks/useQueries';
import { useRowSheet } from '@/hooks/useRowSheet';
import { feedName } from '@/lib/feedName';
import { formatTimestamp } from '@/lib/format';
import { dataSecurityPath, settingsPath } from '@/lib/routes';

/** Translated title and hint of a notice (the backend sends kind + numbers, never UI text). */
function useNoticeText() {
  const { t } = useTranslation();
  return useCallback((n: FolioNotice) => {
    const name = n.sourceId ? feedName(t, n.sourceId, n.sourceName) : (n.sourceName ?? '');
    switch (n.kind) {
      case 'quote-source-missing':
        return n.detail === 'account'
          ? { title: t('notices.missingLogin', { count: n.count, name }), hint: t('notices.missingLoginHint') }
          : { title: t('notices.missingKey', { count: n.count, name }), hint: t('notices.missingKeyHint') };
      case 'quote-source-expired':
        return { title: t('notices.expired', { count: n.count, name }), hint: t('notices.expiredHint') };
      case 'quote-key-rejected':
        return { title: t('notices.keyRejected', { count: n.count, name }), hint: t('notices.keyRejectedHint') };
      case 'quote-feed-discontinued':
        return { title: t('notices.discontinued', { count: n.count, name }), hint: t('notices.discontinuedHint') };
      case 'quote-refresh-failed':
        return { title: t('notices.refreshFailed', { count: n.count, name }), hint: n.detail ?? '' };
      case 'search-source-failed':
        return { title: t('notices.searchFailed', { count: n.count, name }), hint: n.detail ?? '' };
      case 'file-unreadable':
        return { title: t('notices.fileUnreadable', { name }), hint: t('notices.fileUnreadableHint') };
      case 'file-locked':
        return { title: t('notices.fileLocked', { name }), hint: t('notices.fileLockedHint') };
      default:
        return { title: n.message, hint: '' };
    }
  }, [t]);
}

type AlertTab = 'warnings' | 'errors';

/**
 * Alerts ("Meldungen"), split like log levels: warnings are derived from the current state
 * (quote source without key/login, failed refresh) and go away on their own once fixed; errors are
 * unexpected backend failures, grouped with count and stack trace, open until marked done.
 */
export function NoticesPage() {
  const { t } = useTranslation();
  const query = useNoticesQuery();
  const [chosen, setChosen] = useState<AlertTab | null>(null);
  const data = query.data;
  // Lock the auto-selected initial tab once data loads so resolving the last error stays on Errors ("No errors").
  useEffect(() => {
    if (chosen === null && data) {
      setChosen(data.errorLog.length > 0 && data.notices.length === 0 ? 'errors' : 'warnings');
    }
  }, [chosen, data]);
  const tab: AlertTab = chosen ?? (data && data.errorLog.length > 0 && data.notices.length === 0 ? 'errors' : 'warnings');

  return (
    <Page>
      <PageHeader
        title={t('notices.title')}
        tabs={
          <PageTabs
            value={tab}
            onValueChange={setChosen}
            ariaLabel={t('notices.title')}
            tabs={[
              { value: 'warnings', label: t('notices.warnings'), icon: TriangleAlert, count: data?.notices.length },
              { value: 'errors', label: t('notices.errors'), icon: CircleAlert, count: data?.errorLog.length },
            ]}
          />
        }
      />
      <TabPanel index={tab === 'warnings' ? 0 : 1}>
        <QueryState query={query} loading={<ListSkeleton rows={2} className="p-3.5 md:p-0" />}>
          {(d) => (tab === 'warnings' ? <WarningsList notices={d.notices} /> : <ErrorsList errors={d.errorLog} />)}
        </QueryState>
      </TabPanel>
    </Page>
  );
}

function AllClear({ label }: { label: string }) {
  return (
    <PageSection>
      <div className="flex flex-col items-center justify-center py-12 px-4 text-center">
        <div className="flex h-11 w-11 items-center justify-center rounded-full bg-positive/12 text-positive mb-3">
          <CircleCheck className="h-5 w-5" aria-hidden="true" />
        </div>
        <p className="text-sm font-medium text-fg">{label}</p>
      </div>
    </PageSection>
  );
}

/** Warnings: nothing to dismiss, the sheet leads to where the cause is fixed. */
function WarningsList({ notices }: { notices: FolioNotice[] }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const text = useNoticeText();
  const sheet = useRowSheet<FolioNotice>();

  const columns = useMemo<DataTableColumn<FolioNotice>[]>(
    () => [
      {
        id: 'notice',
        header: '',
        cell: (n) => {
          const { title, hint } = text(n);
          return (
            <div className="flex items-start gap-3">
              <TriangleAlert className="mt-0.5 h-5 w-5 shrink-0 text-warning" aria-hidden="true" />
              <div className="min-w-0">
                <div className="font-medium text-fg wrap-anywhere">{title}</div>
                {hint && <div className="text-xs text-fg-muted line-clamp-1 wrap-anywhere">{hint}</div>}
              </div>
            </div>
          );
        },
      },
    ],
    [text],
  );

  if (notices.length === 0) return <AllClear label={t('notices.noWarnings')} />;
  return (
    <PageSection>
      <PagedList
        rows={notices}
        columns={columns}
        getRowKey={(n) => n.id}
        rowType="event"
        onRowClick={sheet.open}
        getRowAriaLabel={(n) => text(n).title}
        emptyTitle={t('notices.noWarnings')}
        renderMobileRow={(n) => {
          const { title, hint } = text(n);
          return {
            main: (
              <div className="flex items-start gap-3">
                <TriangleAlert className="mt-0.5 h-5 w-5 shrink-0 text-warning" aria-hidden="true" />
                <div className="min-w-0">
                  <div className="text-sm font-medium text-fg wrap-anywhere">{title}</div>
                  {hint && <div className="text-[11px] text-fg-muted line-clamp-2 wrap-anywhere">{hint}</div>}
                </div>
              </div>
            ),
          };
        }}
      />
      <RowSheet sheet={sheet}>
        {(n, open, close) => (
          <DetailSheet
            open={open && Boolean(n)}
            onOpenChange={(next) => !next && close()}
            title={n ? text(n).title : ''}
            actions={
              n?.action === 'quote-sources' && (
                <Button
                  variant="secondary"
                  onClick={() => {
                    close();
                    navigate(settingsPath('quote-sources'));
                  }}
                >
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  {t('notices.toQuoteSources')}
                </Button>
              )
            }
          >
            {n && <NoticeDetail notice={n} hint={text(n).hint} onLeave={close} />}
          </DetailSheet>
        )}
      </RowSheet>
    </PageSection>
  );
}

/** Errors: unexpected failures, newest first; the sheet shows the stack trace and marks it done. */
function ErrorsList({ errors }: { errors: ErrorLogEntry[] }) {
  const { t } = useTranslation();
  const { locale } = usePortfolio();
  const sheet = useRowSheet<ErrorLogEntry>();
  const resolve = useResolveErrorMutation();
  const writeLock = useWriteLockReason();
  const shortType = (type: string) => type.slice(type.lastIndexOf('.') + 1);

  const columns = useMemo<DataTableColumn<ErrorLogEntry>[]>(
    () => [
      {
        id: 'error',
        header: '',
        cell: (e) => (
          <div className="flex items-start gap-3">
            <CircleAlert className="mt-0.5 h-5 w-5 shrink-0 text-negative" aria-hidden="true" />
            <div className="min-w-0">
              <div className="font-medium text-fg wrap-anywhere">{e.where}</div>
              <div className="text-xs text-fg-muted line-clamp-1 wrap-anywhere">
                {shortType(e.type)}
                {e.message ? `: ${e.message}` : ''}
              </div>
            </div>
          </div>
        ),
      },
      {
        id: 'when',
        header: '',
        align: 'right',
        cellClassName: 'whitespace-nowrap text-xs text-fg-muted tabular-nums',
        cell: (e) => (
          <>
            <div>{formatTimestamp(e.lastAt, locale)}</div>
            {e.count > 1 && <div className="text-fg-subtle">{t('notices.times', { count: e.count })}</div>}
          </>
        ),
      },
    ],
    [t, locale],
  );

  if (errors.length === 0) return <AllClear label={t('notices.noErrors')} />;
  return (
    <PageSection>
      {errors.length > 1 && (
        <div className="flex justify-end px-3 py-2 md:px-4">
          <Button
            variant="ghost"
            size="sm"
            busy={resolve.isPending && resolve.variables === null}
            disabled={Boolean(writeLock)}
            title={writeLock}
            onClick={() => resolve.mutate(null)}
          >
            <Check className="h-3.5 w-3.5" aria-hidden="true" />
            {t('notices.resolveAll')}
          </Button>
        </div>
      )}
      <MutationError mutation={resolve} />
      <PagedList
        rows={errors}
        columns={columns}
        getRowKey={(e) => e.id}
        rowType="event"
        onRowClick={sheet.open}
        getRowAriaLabel={(e) => e.where}
        emptyTitle={t('notices.noErrors')}
        renderMobileRow={(e) => ({
          main: (
            <div className="flex items-start gap-3">
              <CircleAlert className="mt-0.5 h-5 w-5 shrink-0 text-negative" aria-hidden="true" />
              <div className="min-w-0">
                <div className="text-sm font-medium text-fg wrap-anywhere">{e.where}</div>
                <div className="text-[11px] text-fg-muted line-clamp-2 wrap-anywhere">
                  {shortType(e.type)}
                  {e.message ? `: ${e.message}` : ''}
                </div>
              </div>
            </div>
          ),
          aside: (
            <div className="text-[11px] text-fg-muted tabular-nums text-right">
              {formatTimestamp(e.lastAt, locale)}
              {e.count > 1 && <div>{t('notices.times', { count: e.count })}</div>}
            </div>
          ),
        })}
      />
      <RowSheet sheet={sheet}>
        {(e, open, close) => (
          <DetailSheet
            open={open && Boolean(e)}
            onOpenChange={(next) => !next && close()}
            title={e?.where ?? ''}
            subtitle={e && shortType(e.type)}
            actions={
              e && (
                <Button
                  variant="secondary"
                  busy={resolve.isPending && resolve.variables === e.id}
                  disabled={Boolean(writeLock)}
                  title={writeLock}
                  onClick={() => resolve.mutate(e.id, { onSuccess: close })}
                >
                  <Check className="h-4 w-4" aria-hidden="true" />
                  {t('notices.resolve')}
                </Button>
              )
            }
          >
            {e && (
              <div className="space-y-4">
                <DetailFields
                  fields={[
                    { label: t('notices.errorMessage'), value: e.message },
                    { label: t('notices.count'), value: e.count },
                    { label: t('notices.firstAt'), value: formatTimestamp(e.firstAt, locale, true) },
                    { label: t('notices.lastAt'), value: formatTimestamp(e.lastAt, locale, true) },
                  ]}
                />
                <ErrorDetail text={e.stackTrace} maxHeightClassName="max-h-96" />
              </div>
            )}
          </DetailSheet>
        )}
      </RowSheet>
    </PageSection>
  );
}

/** Body of a notice's sheet: what to do, then every affected security with its own error text. */
function NoticeDetail({ notice, hint, onLeave }: { notice: FolioNotice; hint: string; onLeave: () => void }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { selectedFileId } = usePortfolio();
  const locked = useLockedFiles().find((f) => notice.kind === 'file-locked' && f.id === notice.items[0]?.fileId);
  const technical = notice.kind === 'quote-refresh-failed' || notice.kind === 'search-source-failed';
  // One login or key fixes all of them; only a source that fails is looked at per security.
  const perSecurity = notice.kind === 'quote-refresh-failed' || notice.kind === 'quote-feed-discontinued';
  return (
    <div className="space-y-4">
      {!technical && hint && <p className="text-sm text-fg-muted">{hint}</p>}
      {locked && <FileUnlockForm file={locked} onOpened={onLeave} />}
      {notice.kind === 'file-locked' ? null : notice.items.length > 0 ? (
        <ul className={perSecurity ? 'space-y-4' : 'space-y-1.5'} aria-label={t('notices.affected')}>
          {notice.items.map((item) => (
            <li key={`${item.fileId}/${item.securityUuid ?? item.name}`} className="space-y-1.5">
              <div className="text-sm font-medium text-fg">{item.name}</div>
              {item.detail && <ErrorDetail text={item.detail} maxHeightClassName="max-h-32" />}
              {perSecurity && item.securityUuid && item.fileId === selectedFileId && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    onLeave();
                    navigate(dataSecurityPath(item.securityUuid!, 'quotes'));
                  }}
                >
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  {t('notices.toSecurity')}
                </Button>
              )}
              {perSecurity && item.fileId && item.securityUuid && notice.sourceId && (
                <StopFetchAction fileId={item.fileId} uuid={item.securityUuid} feed={notice.sourceId} />
              )}
            </li>
          ))}
          {notice.count > notice.items.length && (
            <li className="text-xs text-fg-subtle">{t('notices.more', { count: notice.count - notice.items.length })}</li>
          )}
        </ul>
      ) : (
        (technical || notice.kind === 'quote-key-rejected') && notice.detail && <ErrorDetail text={notice.detail} />
      )}
    </div>
  );
}

/**
 * Stops automatic quotes for one security (quote feed -> manual, PP's "no automatic download"),
 * with undo back to the feed it had. Not inactive: the security stays visible everywhere.
 */
function StopFetchAction({ fileId, uuid, feed }: { fileId: string; uuid: string; feed: string }) {
  const { t } = useTranslation();
  const canWrite = useCanWrite();
  const writeLock = useWriteLockReason();
  const mutation = useSetQuoteFeedMutation();
  const [stopped, setStopped] = useState(false);
  const set = (nextFeed: string, nowStopped: boolean) =>
    mutation.mutate({ fileId, uuid, feed: nextFeed }, { onSuccess: () => setStopped(nowStopped) });
  return (
    <div className="space-y-1.5">
      {stopped ? (
        <div className="flex items-center gap-2 text-xs text-fg-muted">
          <Check className="h-3.5 w-3.5 text-positive" aria-hidden="true" />
          <span>{t('notices.fetchStopped')}</span>
          <Button variant="ghost" size="sm" busy={mutation.isPending} onClick={() => set(feed, false)}>
            {t('watchlists.undo')}
          </Button>
        </div>
      ) : (
        <Button
          variant="secondary"
          size="sm"
          disabled={!canWrite}
          title={writeLock}
          busy={mutation.isPending}
          onClick={() => set('MANUAL', true)}
        >
          <CirclePause className="h-3.5 w-3.5" aria-hidden="true" />
          {t('notices.stopFetch')}
        </Button>
      )}
      <MutationError mutation={mutation} />
    </div>
  );
}
