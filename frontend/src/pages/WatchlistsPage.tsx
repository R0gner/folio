import { useMemo, useState } from 'react';
import { Pencil, Plus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { Watchlist, WatchlistEntry } from '@/api/types';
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/Select';
import { useOpenSecurity } from '@/hooks/useAppNavigation';
import { isString, usePersistentState } from '@/hooks/usePersistentState';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useCanWrite, useInstrumentsQuery, useWatchlistMutation, useWatchlistsQuery } from '@/hooks/useQueries';
import { useScrollRestoration } from '@/hooks/useScrollRestoration';
import { formatCurrency, formatDate, formatPercent } from '@/lib/format';

const NEW_LIST = '__new__';

function changeTone(v: number | null): string {
  return v === null || v === 0 ? 'text-fg-muted' : v > 0 ? 'text-positive' : 'text-negative';
}

/**
 * Portfolio Performance's watchlists. Entries are object rows to the security page; removing a
 * security happens there (star), one level deeper, so rows stay a single action.
 */
export function WatchlistsPage() {
  const { t } = useTranslation();
  const canWrite = useCanWrite();
  const query = useWatchlistsQuery();
  const [selectedName, setSelectedName] = usePersistentState('folio.watchlists.selected', '', {
    isValid: isString,
    storage: 'local',
  });
  const [editing, setEditing] = useState<'create' | 'rename' | null>(null);
  const [adding, setAdding] = useState(false);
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
                onValueChange={(v) => (v === NEW_LIST ? setEditing('create') : setSelectedName(v))}
              >
                <SelectTrigger aria-label={t('watchlists.select')} className="flex-1 md:w-52 h-10 md:h-9">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {lists.map((w) => (
                    <SelectItem key={w.name} value={w.name}>
                      {w.name}
                    </SelectItem>
                  ))}
                  {canWrite && <SelectItem value={NEW_LIST}>{t('watchlists.newList')}</SelectItem>}
                </SelectContent>
              </Select>
              {canWrite && current && (
                <>
                  <Button
                    variant="secondary"
                    size="icon"
                    className="h-10 w-10 md:h-9 md:w-9 shrink-0"
                    aria-label={t('watchlists.edit')}
                    title={t('watchlists.edit')}
                    onClick={() => setEditing('rename')}
                  >
                    <Pencil className="h-4 w-4" />
                  </Button>
                  <Button className="h-10 md:h-9 shrink-0" onClick={() => setAdding(true)}>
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
            <EntriesSection watchlist={current} />
          ) : (
            <PageSection>
              <EmptyState title={t('watchlists.empty')} description={t('watchlists.emptyHint')} />
              {canWrite && (
                <div className="flex justify-center pb-8 -mt-4">
                  <Button onClick={() => setEditing('create')}>
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    {t('watchlists.newList')}
                  </Button>
                </div>
              )}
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

function EntriesSection({ watchlist }: { watchlist: Watchlist }) {
  const { t } = useTranslation();
  const { locale } = usePortfolio();
  const openSecurity = useOpenSecurity();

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
        cell: (e) => (
          <span className={changeTone(e.changePct)}>
            {formatPercent(e.changePct, locale, { signed: true, isRatio: true })}
          </span>
        ),
      },
    ],
    [t, locale],
  );

  return (
    <PageSection title={watchlist.name} aside={t('watchlists.count', { count: watchlist.securities.length })}>
      <PagedList
        rows={watchlist.securities}
        columns={columns}
        getRowKey={(e) => e.uuid}
        rowType="object"
        onRowClick={(e) => openSecurity(e.uuid)}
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
              <div className={`text-[11px] tabular-nums ${changeTone(e.changePct)}`}>
                {formatPercent(e.changePct, locale, { signed: true, isRatio: true })}
              </div>
            </>
          ),
        })}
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
          <Button size="sm" disabled={!trimmed || mutation.isPending} onClick={save}>
            {t('watchlists.save')}
          </Button>
        </>
      }
    >
      <form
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
