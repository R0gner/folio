import { useCallback, useMemo } from 'react';
import { ArrowRight, CircleAlert, CircleCheck, TriangleAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import type { FolioNotice } from '@/api/types';
import { Page, PageSection } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/Button';
import type { DataTableColumn } from '@/components/ui/DataTable';
import { DetailSheet, RowSheet } from '@/components/ui/DetailSheet';
import { ErrorDetail } from '@/components/ui/ErrorDetail';
import { PagedList } from '@/components/ui/PagedList';
import { ListSkeleton, QueryState } from '@/components/ui/QueryState';
import { useNoticesQuery } from '@/hooks/useQueries';
import { useRowSheet } from '@/hooks/useRowSheet';
import { cn } from '@/lib/cn';

/** Translated title and hint of a notice (the backend sends kind + numbers, never UI text). */
function useNoticeText() {
  const { t } = useTranslation();
  return useCallback((n: FolioNotice) => {
    const name = n.sourceName ?? n.sourceId ?? '';
    switch (n.kind) {
      case 'quote-source-missing':
        return n.detail === 'account'
          ? { title: t('notices.missingLogin', { count: n.count, name }), hint: t('notices.missingLoginHint') }
          : { title: t('notices.missingKey', { count: n.count, name }), hint: t('notices.missingKeyHint') };
      case 'quote-source-expired':
        return { title: t('notices.expired', { count: n.count, name }), hint: t('notices.expiredHint') };
      case 'quote-key-rejected':
        return { title: t('notices.keyRejected', { count: n.count, name }), hint: n.detail ?? '' };
      case 'quote-feed-discontinued':
        return { title: t('notices.discontinued', { count: n.count, name }), hint: t('notices.discontinuedHint') };
      case 'quote-refresh-failed':
        return { title: t('notices.refreshFailed', { count: n.count, name }), hint: n.detail ?? '' };
      default:
        return { title: n.message, hint: '' };
    }
  }, [t]);
}

function SeverityIcon({ notice, className }: { notice: FolioNotice; className?: string }) {
  const Icon = notice.severity === 'error' ? CircleAlert : TriangleAlert;
  return (
    <Icon
      aria-hidden="true"
      className={cn('h-5 w-5 shrink-0', notice.severity === 'error' ? 'text-negative' : 'text-warning', className)}
    />
  );
}

/**
 * Open problems that stay until they are fixed (quote sources without key/login, failed refreshes).
 * Nothing to dismiss: a row leads to where the problem is solved, and the notice goes away on its own.
 */
export function NoticesPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const query = useNoticesQuery();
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
              <SeverityIcon notice={n} className="mt-0.5" />
              <div className="min-w-0">
                <div className="font-medium text-fg">{title}</div>
                {hint && <div className="text-xs text-fg-muted line-clamp-1 break-all">{hint}</div>}
              </div>
            </div>
          );
        },
      },
    ],
    [t, text],
  );

  return (
    <Page>
      <PageHeader title={t('notices.title')} />
      <QueryState query={query} loading={<ListSkeleton rows={2} className="p-3.5 md:p-0" />}>
        {(data) =>
          data.notices.length === 0 ? (
            <PageSection>
              <div className="flex flex-col items-center justify-center py-12 px-4 text-center">
                <div className="flex h-11 w-11 items-center justify-center rounded-full bg-positive/12 text-positive mb-3">
                  <CircleCheck className="h-5 w-5" aria-hidden="true" />
                </div>
                <p className="text-sm font-medium text-fg">{t('notices.allGood')}</p>
              </div>
            </PageSection>
          ) : (
            <PageSection>
              <PagedList
                rows={data.notices}
                columns={columns}
                getRowKey={(n) => n.id}
                rowType="event"
                onRowClick={sheet.open}
                getRowAriaLabel={(n) => text(n).title}
                emptyTitle={t('notices.allGood')}
                renderMobileRow={(n) => {
                  const { title, hint } = text(n);
                  return {
                    main: (
                      <div className="flex items-start gap-3">
                        <SeverityIcon notice={n} className="mt-0.5" />
                        <div className="min-w-0">
                          <div className="text-sm font-medium text-fg">{title}</div>
                          {hint && <div className="text-[11px] text-fg-muted line-clamp-2 break-all">{hint}</div>}
                        </div>
                      </div>
                    ),
                  };
                }}
              />
            </PageSection>
          )
        }
      </QueryState>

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
                    navigate('/quote-sources');
                  }}
                >
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  {t('notices.toQuoteSources')}
                </Button>
              )
            }
          >
            {n && <NoticeDetail notice={n} hint={text(n).hint} />}
          </DetailSheet>
        )}
      </RowSheet>
    </Page>
  );
}

/** Body of a notice's sheet: what to do, then every affected security with its own error text. */
function NoticeDetail({ notice, hint }: { notice: FolioNotice; hint: string }) {
  const { t } = useTranslation();
  const technical = notice.kind === 'quote-refresh-failed' || notice.kind === 'quote-key-rejected';
  return (
    <div className="space-y-4">
      {!technical && hint && <p className="text-sm text-fg-muted">{hint}</p>}
      {notice.items.length > 0 ? (
        <ul className="space-y-3" aria-label={t('notices.affected')}>
          {notice.items.map((item) => (
            <li key={item.name} className="space-y-1.5">
              <div className="text-sm font-medium text-fg">{item.name}</div>
              {item.detail && <ErrorDetail text={item.detail} maxHeightClassName="max-h-32" />}
            </li>
          ))}
          {notice.count > notice.items.length && (
            <li className="text-xs text-fg-subtle">{t('notices.more', { count: notice.count - notice.items.length })}</li>
          )}
        </ul>
      ) : (
        technical && notice.detail && <ErrorDetail text={notice.detail} />
      )}
    </div>
  );
}
