import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Pencil, Plus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { Watchlist, WatchlistEntry } from '@/api/types';
import { PriceChange } from '@/components/domain/PriceChange';
import { Page, PageSection } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/Button';
import type { DataTableColumn } from '@/components/ui/DataTable';
import { BottomSheet, ModalDialog } from '@/components/ui/Dialog';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { PagedList } from '@/components/ui/PagedList';
import { EmptyState, ListSkeleton, MutationError, QueryState } from '@/components/ui/QueryState';
import { SearchInput } from '@/components/ui/SearchInput';
import { Snackbar } from '@/components/ui/Snackbar';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/Select';
import { useOpenSecurity } from '@/hooks/useAppNavigation';
import { isString, usePersistentState } from '@/hooks/usePersistentState';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useCanWrite, useInstrumentsQuery, usePrefetchSecurity, useWatchlistMutation, useWatchlistsQuery, useWriteLockReason } from '@/hooks/useQueries';
import { useScrollRestoration } from '@/hooks/useScrollRestoration';
import { formatCurrency, formatDate } from '@/lib/format';

const NEW_LIST = '__new__';

/**
 * Portfolio Performance's watchlists. Entries are object rows to the security page; removing a
 * security happens there (star), one level deeper, so rows stay a single action.
 */
export function WatchlistsPage() {
  const { t } = useTranslation();
  const canWrite = useCanWrite();
  const writeLock = useWriteLockReason();
  const query = useWatchlistsQuery();
  const [selectedName, setSelectedName] = usePersistentState('folio.watchlists.selected', '', {
    isValid: isString,
    storage: 'local',
  });
  const [editing, setEditing] = useState<'create' | 'rename' | null>(null);
  const [adding, setAdding] = useState(false);
  const createOnClose = useRef(false);
  useScrollRestoration(Boolean(query.data));

  const lists = query.data?.watchlists ?? [];
  const current = lists.find((w) => w.name === selectedName) ?? lists[0] ?? null;

  return (
    <Page>
      <PageHeader
        title={t('watchlists.title')}
        actions={
          lists.length > 0 && (
            <div className="flex items-center gap-2">
              <Select
                value={current?.name ?? ''}
                onValueChange={(v) => (v === NEW_LIST ? (createOnClose.current = true) : setSelectedName(v))}
              >
                <SelectTrigger aria-label={t('watchlists.select')} className="flex-1 md:w-52 h-9">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent
                  onCloseAutoFocus={() => {
                    // Open the dialog only after the menu has put focus back on its trigger: the dialog
                    // then focuses its Name field and returns to the trigger when it closes.
                    if (!createOnClose.current) return;
                    createOnClose.current = false;
                    setEditing('create');
                  }}
                >
                  {lists.map((w) => (
                    <SelectItem key={w.name} value={w.name}>
                      {w.name}
                    </SelectItem>
                  ))}
                  {canWrite && <SelectItem value={NEW_LIST}>{t('watchlists.newList')}</SelectItem>}
                </SelectContent>
              </Select>
              {current && (
                <>
                  <Button
                    variant="secondary"
                    size="icon"
                    className="shrink-0"
                    disabled={!canWrite}
                    aria-label={t('watchlists.edit')}
                    title={writeLock ?? t('watchlists.edit')}
                    onClick={() => setEditing('rename')}
                  >
                    <Pencil className="h-4 w-4" />
                  </Button>
                  <Button className="shrink-0" disabled={!canWrite} title={writeLock} onClick={() => setAdding(true)}>
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    <span className="hidden sm:inline">{t('watchlists.addSecurity')}</span>
                    <span className="sm:hidden">{t('watchlists.add')}</span>
                  </Button>
                </>
              )}
            </div>
          )
        }
      />

      <QueryState query={query} loading={<ListSkeleton rows={4} className="p-3.5 md:p-0" />}>
        {() =>
          current ? (
            <EntriesSection watchlist={current} canWrite={canWrite} />
          ) : (
            <PageSection>
              <EmptyState title={t('watchlists.empty')} description={t('watchlists.emptyHint')} />
              <div className="flex justify-center pb-8 -mt-4">
                <Button disabled={!canWrite} title={writeLock} onClick={() => setEditing('create')}>
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  {t('watchlists.newList')}
                </Button>
              </div>
            </PageSection>
          )
        }
      </QueryState>

      {editing && (
        <WatchlistDialog
          key={`${editing}:${current?.name ?? ''}`}
          mode={editing}
          watchlist={editing === 'rename' ? current : null}
          onClose={() => setEditing(null)}
          onSaved={(name) => setSelectedName(name ?? '')}
        />
      )}
      {current && <AddSecuritySheet open={adding} onOpenChange={setAdding} watchlist={current} />}
    </Page>
  );
}

/**
 * Entries of one watchlist. Removing (swipe left on phones, bin on hover on desktop) hides the row at
 * once and offers undo for 5 s; only then the change is written (one backup, no undo write needed).
 */
function EntriesSection({ watchlist, canWrite }: { watchlist: Watchlist; canWrite: boolean }) {
  const { t } = useTranslation();
  const { locale } = usePortfolio();
  const openSecurity = useOpenSecurity();
  const prefetchSecurity = usePrefetchSecurity();
  const mutation = useWatchlistMutation();
  const { mutate } = mutation;
  const [pending, setPending] = useState<WatchlistEntry | null>(null);
  const pendingRef = useRef<{ entry: WatchlistEntry; list: string } | null>(null);
  // Removed entries stay hidden while their write runs and the list refetches (no flash back).
  const [writing, setWriting] = useState<ReadonlySet<string>>(new Set());

  const commit = useCallback(() => {
    const p = pendingRef.current;
    pendingRef.current = null;
    setPending(null);
    if (!p) return;
    const uuid = p.entry.uuid;
    setWriting((w) => new Set(w).add(uuid));
    mutate([{ op: 'watchlist.update', input: { name: p.list, remove: [uuid] } }], {
      onSettled: () =>
        setWriting((w) => {
          const next = new Set(w);
          next.delete(uuid);
          return next;
        }),
    });
  }, [mutate]);
  const remove = (entry: WatchlistEntry) => {
    if (pendingRef.current) commit();
    pendingRef.current = { entry, list: watchlist.name };
    setPending(entry);
  };
  // Leaving the page (or switching lists) does not drop a pending removal.
  useEffect(() => commit, [commit, watchlist.name]);
  const rows = useMemo(
    () => watchlist.securities.filter((s) => s.uuid !== pending?.uuid && !writing.has(s.uuid)),
    [watchlist, pending, writing],
  );

  const columns = useMemo<DataTableColumn<WatchlistEntry>[]>(
    () => [
      {
        id: 'name',
        header: t('transactions.security'),
        cellClassName: 'max-w-[360px]',
        cell: (e) => (
          <>
            <div className="font-medium text-fg truncate">{e.name}</div>
            <div className="text-[11px] text-fg-subtle">{[e.ticker, e.isin].filter(Boolean).join(' · ')}</div>
          </>
        ),
      },
      {
        id: 'price',
        header: t('holdings.price'),
        align: 'right',
        cellClassName: 'tabular-nums whitespace-nowrap',
        cell: (e) => (
          <>
            <div className="text-fg">{formatCurrency(e.latestPrice, e.currency, locale)}</div>
            {e.latestPriceDate && (
              <div className="text-[11px] text-fg-subtle">{formatDate(e.latestPriceDate, locale)}</div>
            )}
          </>
        ),
      },
      {
        id: 'change',
        header: t('watchlists.change'),
        align: 'right',
        cellClassName: 'tabular-nums whitespace-nowrap',
        cell: (e) => <PriceChange pct={e.changePct} previousDate={e.previousPriceDate} compact />,
      },
    ],
    [t, locale],
  );

  return (
    <PageSection title={watchlist.name} aside={t('watchlists.count', { count: rows.length })}>
      <MutationError mutation={mutation} />
      <PagedList
        rows={rows}
        removable={
          canWrite ? { onRemove: remove, label: (e) => t('watchlists.removeEntry', { name: e.name }) } : undefined
        }
        columns={columns}
        getRowKey={(e) => e.uuid}
        rowType="object"
        onRowClick={(e) => openSecurity(e.uuid)}
        prefetchRow={(e) => prefetchSecurity(e.uuid)}
        getRowAriaLabel={(e) => e.name}
        emptyTitle={t('watchlists.noEntries')}
        compact
        borderedTop
        renderMobileRow={(e) => ({
          main: (
            <>
              <div className="text-sm font-medium text-fg truncate">{e.name}</div>
              <div className="text-[11px] text-fg-muted truncate">{e.ticker ?? e.isin ?? e.currency}</div>
            </>
          ),
          aside: (
            <>
              <div className="text-sm font-semibold tabular-nums text-fg">
                {formatCurrency(e.latestPrice, e.currency, locale)}
              </div>
              <PriceChange pct={e.changePct} previousDate={e.previousPriceDate} compact className="text-[11px]" />
            </>
          ),
        })}
      />
      <Snackbar
        message={pending && t('watchlists.removed', { name: pending.name })}
        actionLabel={t('watchlists.undo')}
        onAction={() => {
          pendingRef.current = null;
          setPending(null);
        }}
        onTimeout={commit}
      />
    </PageSection>
  );
}

/** Create a watchlist, or rename / delete the current one (mounted per open, so the form starts fresh). */
function WatchlistDialog({
  mode,
  watchlist,
  onClose,
  onSaved,
}: {
  mode: 'create' | 'rename';
  watchlist: Watchlist | null;
  onClose: () => void;
  onSaved: (name: string | null) => void;
}) {
  const { t } = useTranslation();
  const mutation = useWatchlistMutation();
  const [name, setName] = useState(mode === 'rename' ? (watchlist?.name ?? '') : '');
  const [confirmDelete, setConfirmDelete] = useState(false);
  // Enter in the field submits through the Save button, so it shares the button's repeat guard.
  const formId = useId();

  const trimmed = name.trim();
  const run = (changes: Parameters<typeof mutation.mutate>[0], next: string | null) =>
    mutation.mutate(changes, {
      onSuccess: () => {
        onSaved(next);
        onClose();
      },
    });
  const save = () => {
    if (!trimmed) return;
    if (mode === 'create') run([{ op: 'watchlist.create', input: { name: trimmed } }], trimmed);
    else if (watchlist && trimmed !== watchlist.name)
      run([{ op: 'watchlist.update', input: { name: watchlist.name, newName: trimmed } }], trimmed);
    else onClose();
  };

  return (
    <ModalDialog
      open
      onOpenChange={(open) => !open && !mutation.isPending && onClose()}
      title={mode === 'create' ? t('watchlists.newList') : t('watchlists.edit')}
      footer={
        <>
          {mode === 'rename' && watchlist && (
            <Button
              variant="ghost"
              size="sm"
              className="mr-auto text-negative hover:text-negative"
              disabled={mutation.isPending}
              onClick={() =>
                confirmDelete
                  ? run([{ op: 'watchlist.delete', input: { name: watchlist.name } }], null)
                  : setConfirmDelete(true)
              }
            >
              {confirmDelete ? t('watchlists.deleteConfirm') : t('watchlists.delete')}
            </Button>
          )}
          <Button variant="ghost" size="sm" disabled={mutation.isPending} onClick={onClose}>
            {t('import.cancel')}
          </Button>
          <Button type="submit" form={formId} size="sm" disabled={!trimmed} busy={mutation.isPending}>
            {t('watchlists.save')}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <FormField label={t('watchlists.name')}>
          {(field) => <Input {...field} autoFocus value={name} onChange={(e) => setName(e.target.value)} />}
        </FormField>
      </form>
      <MutationError mutation={mutation} />
    </ModalDialog>
  );
}

/** Picks securities of the file to add; a tap adds one and keeps the sheet open for more. */
function AddSecuritySheet({
  open,
  onOpenChange,
  watchlist,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  watchlist: Watchlist;
}) {
  const { t } = useTranslation();
  const instruments = useInstrumentsQuery(open);
  const mutation = useWatchlistMutation();
  const [search, setSearch] = useState('');

  const listed = useMemo(() => new Set(watchlist.securities.map((s) => s.uuid)), [watchlist]);
  const candidates = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (instruments.data?.instruments ?? [])
      .filter((i) => !listed.has(i.uuid) && !i.retired)
      .filter((i) => !q || [i.name, i.isin, i.wkn, i.ticker].some((v) => v?.toLowerCase().includes(q)))
      .sort((a, b) => a.name.localeCompare(b.name))
      .slice(0, 50);
  }, [instruments.data, listed, search]);

  return (
    <BottomSheet
      open={open}
      onOpenChange={onOpenChange}
      title={t('watchlists.addTo', { name: watchlist.name })}
      tall
      pinned={<SearchInput value={search} onValueChange={setSearch} label={t('watchlists.searchSecurity')} />}
    >
      <div className="space-y-3">
        <MutationError mutation={mutation} />
        <QueryState query={instruments} loading={<ListSkeleton rows={3} rowClassName="h-10" />}>
          {() =>
            candidates.length === 0 ? (
              <EmptyState title={t('watchlists.noCandidates')} />
            ) : (
              <ul className="divide-y divide-border -mx-5" aria-label={t('watchlists.searchSecurity')}>
                {candidates.map((i) => (
                  <li key={i.uuid}>
                    <button
                      type="button"
                      disabled={mutation.isPending}
                      onClick={() =>
                        mutation.mutate([{ op: 'watchlist.update', input: { name: watchlist.name, add: [i.uuid] } }])
                      }
                      className="w-full flex items-center justify-between gap-3 min-h-[52px] px-5 py-2.5 text-left hover:bg-surface-hover active:bg-surface-hover disabled:opacity-60 focus:outline-none focus-visible:bg-surface-hover cursor-pointer"
                    >
                      <span className="min-w-0">
                        <span className="block text-sm font-medium text-fg truncate">{i.name}</span>
                        <span className="block text-[11px] text-fg-muted truncate">
                          {[i.ticker, i.isin].filter(Boolean).join(' · ') || i.currency}
                        </span>
                      </span>
                      <Plus className="h-4 w-4 text-accent shrink-0" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            )
          }
        </QueryState>
      </div>
    </BottomSheet>
  );
}
