import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Columns3, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { PeriodChange, Watchlist, WatchlistEntry } from '@/api/types';
import { PriceChange } from '@/components/domain/PriceChange';
import { Page, PageSection } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/Button';
import { ColumnsEditor } from '@/components/ui/ColumnsEditor';
import { ConfigurableList, type ColumnDef, type FixedColumn } from '@/components/ui/ConfigurableList';
import type { DataTableColumn } from '@/components/ui/DataTable';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { BottomSheet, ModalDialog } from '@/components/ui/Dialog';
import { FabSpacer, PrimaryAction } from '@/components/ui/Fab';
import { FormField } from '@/components/ui/FormField';
import { InfiniteScrollSentinel } from '@/components/ui/InfiniteScrollSentinel';
import { Input } from '@/components/ui/Input';
import { PagedList } from '@/components/ui/PagedList';
import { EmptyState, ListSkeleton, MutationError, QueryState } from '@/components/ui/QueryState';
import { SearchInput } from '@/components/ui/SearchInput';
import { Snackbar } from '@/components/ui/Snackbar';
import { SplitView } from '@/components/ui/SplitView';
import { useOpenSecurity } from '@/hooks/useAppNavigation';
import { useOpenNewSecurity, usePickedSecurity } from '@/hooks/useNewSecurity';
import { usePageActions } from '@/hooks/usePageActions';
import { isString, usePersistentState } from '@/hooks/usePersistentState';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import {
  useCanWrite,
  useInstrumentsQuery,
  usePrefetchSecurity,
  useSendChangesOnUnload,
  useWatchlistMutation,
  useWatchlistsQuery,
  useWriteLockReason,
} from '@/hooks/useQueries';
import { useRevealedRows } from '@/hooks/useRevealedRows';
import { cn } from '@/lib/cn';
import { formatDate, formatPrice } from '@/lib/format';
import type { PageAction } from '@/lib/pageActions';

/** Columns until a watchlist has its own (same as the backend's default). */
const DEFAULT_COLUMNS = ['price', 'change:1D'];
const WATCHLISTS_PATH = '/watchlists';
const PERIODS: readonly PeriodChange['period'][] = ['1D', '1W', '1M', '3M', '6M', 'YTD', '1Y', '3Y', '5Y'];

type Dialog = 'create' | 'delete' | 'columns' | 'switch' | 'add' | null;

/**
 * Portfolio Performance's watchlists. Wide screens: the lists on the left, the open one on the right;
 * narrower ones show the open list, its name switches lists. Entries are object rows to the security
 * page; removing is a swipe (phone) or the bin on hover (desktop). List actions (columns, rename,
 * delete, new) are in the top bar's ⋯; adding a security is the page's primary action (FAB on phones).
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
  const [dialog, setDialog] = useState<Dialog>(null);
  const [renaming, setRenaming] = useState(false);
  const picked = usePickedSecurity();

  const lists = useMemo(() => query.data?.watchlists ?? [], [query.data]);
  const current = lists.find((w) => w.name === selectedName) ?? lists[0] ?? null;
  const select = useCallback(
    (name: string) => {
      setRenaming(false);
      setSelectedName(name);
    },
    [setSelectedName],
  );

  const actions = useMemo<PageAction[]>(() => {
    if (!canWrite) return [];
    const items: PageAction[] = [];
    if (current) {
      items.push(
        { id: 'columns', group: 'item', label: t('watchlists.columns'), icon: Columns3, onSelect: () => setDialog('columns') },
        { id: 'rename', group: 'item', label: t('watchlists.rename'), icon: Pencil, onSelect: () => setRenaming(true) },
        { id: 'delete', group: 'item', label: t('watchlists.delete'), icon: Trash2, onSelect: () => setDialog('delete') },
      );
    }
    items.push({ id: 'new-watchlist', label: t('watchlists.newList'), icon: Plus, onSelect: () => setDialog('create') });
    return items;
  }, [canWrite, current, t]);
  usePageActions(actions);

  return (
    <Page>
      <PageHeader
        title={t('watchlists.title')}
        actions={
          query.isSuccess &&
          !current && (
            <PrimaryAction
              label={t('watchlists.newList')}
              disabled={!canWrite}
              title={writeLock}
              fab={canWrite}
              onClick={() => setDialog('create')}
            />
          )
        }
      />
      <QueryState query={query} loading={<ListSkeleton rows={4} className="p-3.5 md:p-0" />}>
        {() =>
          current ? (
            <SplitView
              storageKey="folio.split.watchlists"
              width={{ initial: 240, min: 180, max: 480 }}
              className="lg:items-start"
              asideClassName="hidden lg:block"
              aside={
                <PageSection>
                  <ListsList lists={lists} current={current.name} onSelect={select} />
                </PageSection>
              }
            >
              <WatchlistPane
                key={current.name}
                watchlist={current}
                canSwitch={lists.length > 1 || canWrite}
                added={picked}
                renaming={renaming}
                onRenamed={(name) => {
                  setRenaming(false);
                  if (name) setSelectedName(name);
                }}
                onDialog={setDialog}
              />
            </SplitView>
          ) : (
            <>
              <PageSection>
                <EmptyState title={t('watchlists.empty')} description={t('watchlists.emptyHint')} />
              </PageSection>
              {canWrite && <FabSpacer />}
            </>
          )
        }
      </QueryState>

      {dialog === 'create' && (
        <CreateDialog
          onClose={() => setDialog(null)}
          onCreated={(name) => {
            setDialog(null);
            select(name);
          }}
        />
      )}
      {current && (
        <>
          <SwitchSheet
            open={dialog === 'switch'}
            onOpenChange={(open) => setDialog(open ? 'switch' : null)}
            lists={lists}
            current={current.name}
            onSelect={(name) => {
              setDialog(null);
              select(name);
            }}
            onCreate={canWrite ? () => setDialog('create') : undefined}
          />
          <DeleteDialog
            open={dialog === 'delete'}
            onClose={() => setDialog(null)}
            watchlist={current}
            onDeleted={() => {
              setDialog(null);
              setSelectedName('');
            }}
          />
          <ColumnsDialog open={dialog === 'columns'} onClose={() => setDialog(null)} watchlist={current} />
          <AddSecuritySheet open={dialog === 'add'} onOpenChange={(open) => setDialog(open ? 'add' : null)} watchlist={current} />
        </>
      )}
    </Page>
  );
}

/** Wide screens: every watchlist with its size; the open one is highlighted. */
function ListsList({ lists, current, onSelect }: { lists: readonly Watchlist[]; current: string; onSelect: (name: string) => void }) {
  const { t } = useTranslation();
  const columns = useMemo<DataTableColumn<Watchlist>[]>(
    () => [
      { id: 'name', header: t('watchlists.lists'), fill: true, cell: (w) => <span className="block truncate font-medium text-fg">{w.name}</span> },
      { id: 'count', header: '', align: 'right', cellClassName: 'tabular-nums text-fg-muted', cell: (w) => w.securities.length },
    ],
    [t],
  );
  return (
    <PagedList
      rows={lists}
      columns={columns}
      getRowKey={(w) => w.name}
      rowType="object"
      onRowClick={(w) => onSelect(w.name)}
      getRowAriaLabel={(w) => w.name}
      getRowClassName={(w) => (w.name === current ? 'bg-surface-hover' : undefined)}
      compact
    />
  );
}

/**
 * The open watchlist: its name (tap to switch lists below 1024 px; inline field while renaming), the
 * count, and the entries in the list's own columns.
 */
function WatchlistPane({
  watchlist,
  canSwitch,
  added,
  renaming,
  onRenamed,
  onDialog,
}: {
  watchlist: Watchlist;
  canSwitch: boolean;
  /** Security that just came back from the online search; its row is marked. */
  added: string | null;
  renaming: boolean;
  onRenamed: (name: string | null) => void;
  onDialog: (dialog: Dialog) => void;
}) {
  const { t } = useTranslation();
  const canWrite = useCanWrite();
  const writeLock = useWriteLockReason();
  const openSecurity = useOpenSecurity();
  const prefetchSecurity = usePrefetchSecurity();
  const mutation = useWatchlistMutation();
  const { mutate } = mutation;
  const fixed = useNameColumn();
  const defs = useColumnDefs();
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
  // Leaving the page (or switching lists) does not drop a pending removal; nor does a reload or closing
  // the tab inside the undo window (keepalive request, the page is gone before a normal one finishes).
  useEffect(() => commit, [commit]);
  const sendOnUnload = useSendChangesOnUnload();
  useEffect(() => {
    const flush = () => {
      const p = pendingRef.current;
      if (!p) return;
      pendingRef.current = null;
      sendOnUnload([{ op: 'watchlist.update', input: { name: p.list, remove: [p.entry.uuid] } }]);
    };
    // beforeunload for reloads (some engines skip pagehide there), pagehide for mobile tab discards.
    window.addEventListener('beforeunload', flush);
    window.addEventListener('pagehide', flush);
    return () => {
      window.removeEventListener('beforeunload', flush);
      window.removeEventListener('pagehide', flush);
    };
  }, [sendOnUnload]);
  const rows = useMemo(
    () => watchlist.securities.filter((s) => s.uuid !== pending?.uuid && !writing.has(s.uuid)),
    [watchlist, pending, writing],
  );

  return (
    <>
      <PageSection className="min-w-0">
        <div className="px-3.5 pt-3 pb-3 md:px-5 md:pt-4">
          {renaming ? (
            <RenameForm watchlist={watchlist} onDone={onRenamed} />
          ) : (
            <PageHeader
              variant="pane"
              title={watchlist.name}
              adornment={
                canSwitch && (
                  <Button
                    variant="ghost"
                    size="iconSm"
                    className="lg:hidden shrink-0"
                    aria-label={t('watchlists.switch')}
                    title={t('watchlists.switch')}
                    onClick={() => onDialog('switch')}
                  >
                    <ChevronDown className="h-4 w-4" aria-hidden="true" />
                  </Button>
                )
              }
              subtitle={<p className="mt-0.5 text-xs text-fg-muted tabular-nums">{t('watchlists.count', { count: rows.length })}</p>}
              actions={
                <PrimaryAction
                  label={t('watchlists.addSecurity')}
                  disabled={!canWrite}
                  title={writeLock}
                  fab={canWrite && !pending}
                  onClick={() => onDialog('add')}
                />
              }
            />
          )}
        </div>
        <MutationError mutation={mutation} />
        <ConfigurableList
          rows={rows}
          fixed={fixed}
          defs={defs}
          columnIds={watchlist.columns}
          sortKey="folio.watchlists.sort"
          removable={canWrite ? { onRemove: remove, label: (e) => t('watchlists.removeEntry', { name: e.name }) } : undefined}
          getRowKey={(e) => e.uuid}
          rowType="object"
          onRowClick={(e) => openSecurity(e.uuid)}
          prefetchRow={(e) => prefetchSecurity(e.uuid)}
          getRowAriaLabel={(e) => e.name}
          getRowClassName={(e) => (e.uuid === added ? 'bg-accent/10' : undefined)}
          emptyTitle={t('watchlists.noEntries')}
          compact
          borderedTop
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
      {canWrite && <FabSpacer />}
    </>
  );
}

function useNameColumn(): FixedColumn<WatchlistEntry> {
  const { t } = useTranslation();
  return useMemo(
    () => ({
      header: t('transactions.security'),
      sortValue: (e) => e.name,
      cell: (e) => (
        <>
          <div className="font-medium text-fg truncate">{e.name}</div>
          <div className="text-[11px] text-fg-subtle truncate">{[e.ticker, e.isin].filter(Boolean).join(' · ')}</div>
        </>
      ),
      mobile: (e) => (
        <>
          <div className="text-sm font-medium text-fg truncate">{e.name}</div>
          <div className="text-[11px] text-fg-muted truncate">{e.ticker ?? e.isin ?? e.currency}</div>
        </>
      ),
    }),
    [t],
  );
}

const changeOf = (e: WatchlistEntry, period: PeriodChange['period']) => e.changes.find((c) => c.period === period);

/** Every column a watchlist can show: the latest price and its change over each period. */
function useColumnDefs(): ColumnDef<WatchlistEntry>[] {
  const { t } = useTranslation();
  const { locale } = usePortfolio();
  return useMemo(() => {
    const changeGroup = t('watchlists.changeGroup');
    return [
      {
        id: 'price',
        label: t('watchlists.price'),
        header: t('watchlists.price'),
        group: t('watchlists.price'),
        sortValue: (e) => e.latestPrice,
        cell: (e) => (
          <>
            <div className="text-fg">{formatPrice(e.latestPrice, e.currency, locale)}</div>
            {e.latestPriceDate && <div className="text-[11px] text-fg-subtle">{formatDate(e.latestPriceDate, locale)}</div>}
          </>
        ),
        compact: (e) => formatPrice(e.latestPrice, e.currency, locale),
      },
      ...PERIODS.map((period): ColumnDef<WatchlistEntry> => {
        const change = (e: WatchlistEntry) => {
          const c = changeOf(e, period);
          return c ? <PriceChange pct={c.pct} previousDate={c.since} /> : null;
        };
        return {
          id: `change:${period}`,
          label: t('watchlists.changeLong', { period: t(`watchlists.periodLong.${period}`) }),
          short: t(`watchlists.period.${period}`),
          header: t(`watchlists.period.${period}`),
          group: changeGroup,
          sortValue: (e) => changeOf(e, period)?.pct ?? null,
          cell: change,
          compact: change,
        };
      }),
    ];
  }, [t, locale]);
}

/** Renames in place of the title: Enter saves, Escape cancels. */
function RenameForm({ watchlist, onDone }: { watchlist: Watchlist; onDone: (name: string | null) => void }) {
  const { t } = useTranslation();
  const mutation = useWatchlistMutation();
  const [name, setName] = useState(watchlist.name);
  const trimmed = name.trim();
  const save = () => {
    if (!trimmed || trimmed === watchlist.name) return onDone(null);
    mutation.mutate([{ op: 'watchlist.update', input: { name: watchlist.name, newName: trimmed } }], {
      onSuccess: () => onDone(trimmed),
    });
  };
  return (
    <form
      className="space-y-2"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <div className="flex items-center gap-2">
        <Input
          autoFocus
          aria-label={t('watchlists.name')}
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === 'Escape' && !mutation.isPending && onDone(null)}
          className="h-9 text-base font-semibold max-w-md"
        />
        <Button type="button" variant="secondary" size="sm" disabled={mutation.isPending} onClick={() => onDone(null)}>
          {t('import.cancel')}
        </Button>
        <Button type="submit" size="sm" disabled={!trimmed} busy={mutation.isPending}>
          {t('watchlists.save')}
        </Button>
      </div>
      <MutationError mutation={mutation} />
    </form>
  );
}

/** Below 1024 px: the watchlists to switch to, and a new one. */
function SwitchSheet({
  open,
  onOpenChange,
  lists,
  current,
  onSelect,
  onCreate,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  lists: readonly Watchlist[];
  current: string;
  onSelect: (name: string) => void;
  onCreate?: () => void;
}) {
  const { t } = useTranslation();
  const row =
    'w-full flex items-center gap-3 min-h-[48px] px-5 py-2 text-left text-sm hover:bg-surface-hover active:bg-surface-hover focus:outline-none focus-visible:bg-surface-hover cursor-pointer';
  return (
    <BottomSheet open={open} onOpenChange={onOpenChange} title={t('watchlists.lists')} phoneOnly>
      <ul className="divide-y divide-border -mx-5" aria-label={t('watchlists.lists')}>
        {lists.map((w) => (
          <li key={w.name}>
            <button type="button" className={row} aria-current={w.name === current || undefined} onClick={() => onSelect(w.name)}>
              <span className={cn('flex-1 min-w-0 truncate', w.name === current ? 'font-semibold text-fg' : 'text-fg')}>{w.name}</span>
              <span className="text-xs text-fg-muted tabular-nums">{w.securities.length}</span>
              <Check className={cn('h-4 w-4 text-accent shrink-0', w.name !== current && 'invisible')} aria-hidden="true" />
            </button>
          </li>
        ))}
        {onCreate && (
          <li>
            <button type="button" className={cn(row, 'text-accent font-medium')} onClick={onCreate}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              {t('watchlists.newList')}
            </button>
          </li>
        )}
      </ul>
    </BottomSheet>
  );
}

function CreateDialog({ onClose, onCreated }: { onClose: () => void; onCreated: (name: string) => void }) {
  const { t } = useTranslation();
  const mutation = useWatchlistMutation();
  const [name, setName] = useState('');
  // Enter in the field submits through the Save button, so it shares the button's repeat guard.
  const formId = useId();
  const trimmed = name.trim();
  return (
    <ModalDialog
      open
      onOpenChange={(open) => !open && !mutation.isPending && onClose()}
      title={t('watchlists.newList')}
      footer={
        <>
          <Button variant="secondary" size="sm" disabled={mutation.isPending} onClick={onClose}>
            {t('import.cancel')}
          </Button>
          <Button type="submit" form={formId} size="sm" disabled={!trimmed} busy={mutation.isPending}>
            {t('watchlists.create')}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        onSubmit={(e) => {
          e.preventDefault();
          if (trimmed) mutation.mutate([{ op: 'watchlist.create', input: { name: trimmed } }], { onSuccess: () => onCreated(trimmed) });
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

function DeleteDialog({
  open,
  onClose,
  watchlist,
  onDeleted,
}: {
  open: boolean;
  onClose: () => void;
  watchlist: Watchlist;
  onDeleted: () => void;
}) {
  const { t } = useTranslation();
  const mutation = useWatchlistMutation();
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={t('watchlists.deleteTitle')}
      description={t('watchlists.deleteDesc', { name: watchlist.name })}
      confirmLabel={t('watchlists.deleteConfirm')}
      cancelLabel={t('import.cancel')}
      tone="danger"
      busy={mutation.isPending}
      error={mutation.error}
      onConfirm={() => mutation.mutate([{ op: 'watchlist.delete', input: { name: watchlist.name } }], { onSuccess: onDeleted })}
    />
  );
}

/** The open watchlist's columns; saved in the file with the list (PP keeps column setups there too). */
function ColumnsDialog({ open, onClose, watchlist }: { open: boolean; onClose: () => void; watchlist: Watchlist }) {
  const mutation = useWatchlistMutation();
  const defs = useColumnDefs();
  const options = useMemo(() => defs.map(({ id, label, short, group }) => ({ id, label, short, group })), [defs]);
  return (
    <ColumnsEditor
      open={open}
      onOpenChange={(o) => {
        if (o) return;
        mutation.reset();
        onClose();
      }}
      options={options}
      value={watchlist.columns}
      defaults={DEFAULT_COLUMNS}
      busy={mutation.isPending}
      error={<MutationError mutation={mutation} />}
      onApply={(columns) =>
        mutation.mutate([{ op: 'watchlist.update', input: { name: watchlist.name, columns } }], {
          onSuccess: () => {
            mutation.reset();
            onClose();
          },
        })
      }
    />
  );
}

/**
 * Picks securities of the file to add; a tap adds one and keeps the sheet open for more. Anything else is
 * searched online: that leaves for "New security" and comes back with it on this list.
 */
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
  const openNewSecurity = useOpenNewSecurity();
  const text = search.trim();

  const listed = useMemo(() => new Set(watchlist.securities.map((s) => s.uuid)), [watchlist]);
  const candidates = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (instruments.data?.instruments ?? [])
      .filter((i) => !listed.has(i.uuid) && !i.retired)
      .filter((i) => !q || [i.name, i.isin, i.wkn, i.ticker].some((v) => v?.toLowerCase().includes(q)))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [instruments.data, listed, search]);
  const { shown, sentinel } = useRevealedRows(candidates, search);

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
              <>
              <ul className="divide-y divide-border -mx-5" aria-label={t('watchlists.searchSecurity')}>
                {shown.map((i) => (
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
              <InfiniteScrollSentinel {...sentinel} />
              </>
            )
          }
        </QueryState>
        <button
          type="button"
          onClick={() => openNewSecurity({ q: text, watchlist: watchlist.name, returnTo: WATCHLISTS_PATH })}
          className="-mx-5 w-[calc(100%+2.5rem)] flex items-center gap-3 min-h-[52px] border-t border-border px-5 py-2.5 text-left text-sm font-medium text-accent hover:bg-surface-hover active:bg-surface-hover focus:outline-none focus-visible:bg-surface-hover cursor-pointer"
        >
          <Search className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="min-w-0 truncate">{text ? t('watchlists.searchOnlineFor', { text }) : t('watchlists.searchOnline')}</span>
        </button>
      </div>
    </BottomSheet>
  );
}
