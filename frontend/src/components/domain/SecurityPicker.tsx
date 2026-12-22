import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Check, Search, type LucideIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router-dom';
import type { InstrumentMetadata } from '@/api/types';
import { BottomSheet } from '@/components/ui/Dialog';
import { FormField } from '@/components/ui/FormField';
import { InfiniteScrollSentinel } from '@/components/ui/InfiniteScrollSentinel';
import { EmptyState, ListSkeleton, QueryState } from '@/components/ui/QueryState';
import { SearchInput } from '@/components/ui/SearchInput';
import { SelectSheetTrigger } from '@/components/ui/Select';
import { useOpenNewSecurity, usePickedSecurity } from '@/hooks/useNewSecurity';
import { useInstrumentsQuery } from '@/hooks/useQueries';
import { useRevealedRows } from '@/hooks/useRevealedRows';
import { cn } from '@/lib/cn';
import type { NewSecurityParams } from '@/lib/routes';

export const PICKER_ROW =
  'w-full flex items-center gap-3 min-h-[52px] px-5 py-2.5 text-left hover:bg-surface-hover active:bg-surface-hover disabled:opacity-60 focus:outline-none focus-visible:bg-surface-hover cursor-pointer';

/**
 * Who wants the security that is searched online, see `useNewSecurity`; a function for who has to put something
 * away before that page opens.
 */
type OnlineSearch = Omit<NewSecurityParams, 'q'> | ((text: string) => void);

interface SecurityPickerSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  /** Which securities of the file can be picked. */
  offered: (security: InstrumentMetadata) => boolean;
  onPick: (uuid: string) => void;
  disabled?: boolean;
  /** Above the list. */
  intro?: ReactNode;
  /** Sign at the end of a row. */
  icon: (uuid: string) => LucideIcon | null;
  search: OnlineSearch;
}

/** Last row of a picker's list: leaves for "New security". */
export function SearchOnlineRow({ text, search }: { text: string; search: OnlineSearch }) {
  const { t } = useTranslation();
  const openNewSecurity = useOpenNewSecurity();
  return (
    <button
      type="button"
      onClick={() => (typeof search === 'function' ? search(text) : openNewSecurity({ ...search, q: text }))}
      className={cn(PICKER_ROW, '-mx-5 w-[calc(100%+2.5rem)] border-t border-border text-sm font-medium text-accent')}
    >
      <Search className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span className="min-w-0 truncate">{text ? t('securityPicker.searchOnlineFor', { text }) : t('securityPicker.searchOnline')}</span>
    </button>
  );
}

/** Picks a security of the file. Any other one is searched online: that leaves for "New security" and comes back. */
export function SecurityPickerSheet(props: SecurityPickerSheetProps) {
  const { open, onOpenChange, title, offered, onPick, disabled, intro, icon, search } = props;
  const { t } = useTranslation();
  const query = useInstrumentsQuery(open);
  const [typed, setTyped] = useState('');
  const text = typed.trim();

  const sorted = useMemo(
    () => [...(query.data?.instruments ?? [])].sort((a, b) => a.name.localeCompare(b.name)),
    [query.data],
  );
  const q = text.toLowerCase();
  const candidates = sorted
    .filter(offered)
    .filter((i) => !q || [i.name, i.isin, i.wkn, i.ticker].some((v) => v?.toLowerCase().includes(q)));
  const { shown, sentinel } = useRevealedRows(candidates, text);

  return (
    <BottomSheet
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      tall
      pinned={<SearchInput value={typed} onValueChange={setTyped} label={t('securityPicker.search')} />}
    >
      <div className="space-y-3">
        {intro}
        <QueryState query={query} loading={<ListSkeleton rows={3} rowClassName="h-10" />}>
          {() =>
            candidates.length === 0 ? (
              <EmptyState title={t('securityPicker.none')} />
            ) : (
              <>
                <ul className="divide-y divide-border -mx-5" aria-label={t('securityPicker.search')}>
                  {shown.map((i) => {
                    const Icon = icon(i.uuid);
                    return (
                      <li key={i.uuid}>
                        <button type="button" disabled={disabled} onClick={() => onPick(i.uuid)} className={cn(PICKER_ROW, 'justify-between')}>
                          <span className="min-w-0">
                            <span className="block text-sm font-medium text-fg truncate">{i.name}</span>
                            <span className="block text-[11px] text-fg-muted truncate">
                              {[i.ticker, i.isin, i.currency].filter(Boolean).join(' · ')}
                            </span>
                          </span>
                          {Icon && <Icon className="h-4 w-4 text-accent shrink-0" aria-hidden="true" />}
                        </button>
                      </li>
                    );
                  })}
                </ul>
                <InfiniteScrollSentinel {...sentinel} />
              </>
            )
          }
        </QueryState>
        <SearchOnlineRow text={text} search={search} />
      </div>
    </BottomSheet>
  );
}

/**
 * The security of a mask. A search online comes back to this mask, whose `useDraft` kept what was typed, and
 * hands its security to `onChange`.
 */
export function SecurityField({
  value,
  onChange,
}: {
  value: string;
  onChange: (uuid: string) => void;
}) {
  const { t } = useTranslation();
  const instruments = useInstrumentsQuery().data?.instruments;
  const { pathname, search } = useLocation();
  const [open, setOpen] = useState(false);
  const picked = usePickedSecurity(pathname + search);
  useEffect(() => {
    if (picked) onChange(picked);
    // Once, on coming back; `onChange` is new on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [picked]);

  const selected = instruments?.find((i) => i.uuid === value);
  return (
    <>
      <FormField label={t('transactions.security')}>
        {(field) => (
          <SelectSheetTrigger {...field} open={open} onClick={() => setOpen(true)} className="w-full">
            {selected ? [selected.name, selected.currency].filter(Boolean).join(' · ') : t('data.transactions.choose')}
          </SelectSheetTrigger>
        )}
      </FormField>
      {open && (
        <SecurityPickerSheet
          open
          onOpenChange={setOpen}
          title={t('transactions.security')}
          offered={(i) => !i.retired || i.uuid === value}
          onPick={(uuid) => {
            onChange(uuid);
            setOpen(false);
          }}
          icon={(uuid) => (uuid === value ? Check : null)}
          search={{ returnTo: pathname + search }}
        />
      )}
    </>
  );
}
