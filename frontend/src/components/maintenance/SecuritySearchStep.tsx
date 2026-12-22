import { useEffect, useMemo, useRef, useState } from 'react';
import { PencilLine } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { SecurityHit } from '@/api/types';
import { PageSection } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import type { DataTableColumn } from '@/components/ui/DataTable';
import { PagedList } from '@/components/ui/PagedList';
import { EmptyState, ErrorBanner, ListSkeleton, MutationError, QueryState } from '@/components/ui/QueryState';
import { SearchInput } from '@/components/ui/SearchInput';
import { useDebounced } from '@/hooks/useDebounced';
import type { NewSecurity } from '@/hooks/useNewSecurity';
import { useSecuritySearchQuery } from '@/hooks/useSecuritySearch';
import { FROM_TABLET, matchesMedia } from '@/lib/breakpoints';
import { dataSecurityPath, newSecurityPath } from '@/lib/routes';
import { MIN_SEARCH_LENGTH, prefillFrom } from '@/lib/securitySearch';

const SEARCH_DELAY_MS = 200;

/** New security, step 1: one search over the file and every online source. The text lives in the URL. */
export function SecuritySearchStep({ flow }: { flow: NewSecurity }) {
  const { t } = useTranslation();
  const { params, setParams } = flow;
  const searched = params.q ?? '';
  const [text, setText] = useState(searched);
  // On phones the keyboard would cover the results of a search that is already there (Back, watchlist).
  const [autoFocus] = useState(() => !searched || matchesMedia(FROM_TABLET));

  const settled = useDebounced(text.trim(), SEARCH_DELAY_MS);
  const written = useRef(searched);
  useEffect(() => {
    if (settled === written.current) return;
    written.current = settled;
    setParams({ q: settled });
    // Only a new text writes the URL; `setParams` is new on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settled]);

  const byHand = () => {
    // Typed within the delay: Back returns to this text, too.
    setParams({ q: text.trim() });
    flow.createByHand(prefillFrom(text));
  };
  const byHandButton = (
    <Button type="button" variant="secondary" size="sm" onClick={byHand}>
      <PencilLine className="h-3.5 w-3.5" aria-hidden="true" />
      {t('newSecurity.byHand')}
    </Button>
  );

  return (
    <PageSection>
      <div className="px-3.5 pt-3 md:px-5 md:pt-4">
        <PageHeader
          variant="pane"
          title={t('data.securities.new')}
          subtitle={
            params.watchlist && (
              <p className="mt-0.5 text-xs text-fg-muted">{t('newSecurity.forWatchlist', { name: params.watchlist })}</p>
            )
          }
          actions={byHandButton}
        />
      </div>
      <div className="bg-surface px-3.5 pt-3 max-md:sticky max-md:top-[var(--folio-sticky-top)] max-md:z-10 md:px-5">
        <SearchInput value={text} onValueChange={setText} label={t('newSecurity.searchLabel')} autoFocus={autoFocus} />
      </div>
      <SearchResults text={searched} typed={text.trim()} flow={flow} byHandButton={byHandButton} />
    </PageSection>
  );
}

function SearchResults({
  text,
  typed,
  flow,
  byHandButton,
}: {
  /** What is searched for; `typed` runs ahead of it for a moment. */
  text: string;
  typed: string;
  flow: NewSecurity; byHandButton: React.ReactNode;
}) {
  const { t } = useTranslation();
  const query = useSecuritySearchQuery(text);
  const columns = useHitColumns();

  if (text.length < MIN_SEARCH_LENGTH) {
    return <EmptyState title={t('newSecurity.idle')} description={t('newSecurity.searchable')} />;
  }
  const view = query.data;
  const searching = query.isFetching;
  // Hits of the text before stay in place until the first answer, but nobody opens one of them by accident.
  const outdated = query.isPlaceholderData || typed !== text;
  const waiting = view === undefined || (searching && view.hits.length === 0);

  return (
    <>
      {/* Keeps its height, so the rows below never move when the search ends. */}
      <div role="status" className="flex min-h-8 items-center gap-2 px-3.5 text-xs text-fg-muted tabular-nums md:px-5">
        {searching && (
          <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-accent motion-reduce:animate-none" />
        )}
        <span>
          {[
            view && view.hits.length > 0 && !query.isPlaceholderData
              ? view.totalCount > view.hits.length
                ? t('newSecurity.firstHits', { shown: view.hits.length, total: view.totalCount })
                : t('newSecurity.hits', { count: view.hits.length })
              : '',
            searching ? t('newSecurity.searching') : '',
          ]
            .filter(Boolean)
            .join(' · ')}
        </span>
      </div>
      {flow.addition.isError && (
        <div className="px-3.5 pb-3 md:px-5">
          <MutationError mutation={flow.addition} />
        </div>
      )}
      <QueryState
        query={waiting ? { ...query, data: undefined } : query}
        loading={<ListSkeleton rows={4} className="px-3.5 pb-3.5 md:px-5 md:pb-5" />}
        errorClassName="px-3.5 pb-3.5 md:px-5 md:pb-5"
      >
        {({ hits, allFailed }) => (
          <>
            {allFailed && !searching && (
              <div className="px-3.5 pb-3.5 md:px-5">
                <ErrorBanner message={t('newSecurity.allFailed')} onRetry={() => void query.refetch()} />
              </div>
            )}
            {hits.length > 0 ? (
              <PagedList<SecurityHit>
                rows={hits}
                rowType="object"
                getRowKey={(hit) => hit.key}
                getRowAriaLabel={(hit) => hit.name}
                isRowClickable={() => !outdated}
                getRowClassName={() => (outdated ? 'opacity-50' : undefined)}
                getRowHref={(hit) => {
                  // Picked for a page or a watchlist, a security in the file does more than open.
                  if (flow.params.returnTo || (hit.securityUuid && flow.params.watchlist)) return undefined;
                  return hit.securityUuid ? dataSecurityPath(hit.securityUuid) : newSecurityPath({ key: hit.key }, flow.params);
                }}
                onRowClick={(hit) => (hit.securityUuid ? flow.takeExisting(hit.securityUuid) : flow.choose(hit.key))}
                columns={columns}
                renderMobileRow={(hit) => ({ main: <HitName hit={hit} />, aside: hit.securityUuid ? <InFileBadge /> : undefined })}
                borderedTop
              />
            ) : (
              !allFailed && (
                <EmptyState title={t('newSecurity.none', { text })} description={t('newSecurity.searchable')} action={byHandButton} />
              )
            )}
          </>
        )}
      </QueryState>
    </>
  );
}

function useHitColumns(): DataTableColumn<SecurityHit>[] {
  const { t } = useTranslation();
  return useMemo(
    () => [
      { id: 'name', header: t('data.securities.name'), fill: true, cell: (hit) => <HitName hit={hit} /> },
      { id: 'inFile', header: '', align: 'right', cell: (hit) => hit.securityUuid && <InFileBadge /> },
    ],
    [t],
  );
}

function InFileBadge() {
  const { t } = useTranslation();
  return <Badge variant="accent">{t('newSecurity.inFile')}</Badge>;
}

function HitName({ hit }: { hit: SecurityHit }) {
  const { t } = useTranslation();
  return (
    <>
      <div className="text-sm font-medium text-fg truncate">{hit.name}</div>
      <div className="text-[11px] text-fg-muted truncate">
        {[hit.isin ?? hit.listings[0]?.ticker, hit.type !== 'OTHER' && t(`newSecurity.types.${hit.type}`)].filter(Boolean).join(' · ')}
      </div>
    </>
  );
}
