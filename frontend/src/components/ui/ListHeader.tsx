import { useRef, useState, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, Check, Filter, Search, X } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { BottomSheet } from '@/components/ui/Dialog';
import { Input } from '@/components/ui/Input';
import { OptionList, OptionRow } from '@/components/ui/OptionList';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import type { SortState } from '@/hooks/useSort';
import { FROM_TABLET } from '@/lib/breakpoints';
import { cn } from '@/lib/cn';

export interface SortOption<T extends string> {
  value: T;
  label: string;
  /** For the button in the row, where `label` is too long for it. */
  short?: string;
  /** The list's own order: has no direction to flip. */
  plain?: boolean;
}

export interface ListHeaderProps<F extends string> {
  /** Left side: the row count ("12 Positionen", "3 von 12"), optionally with a key figure; `null` where there is none. */
  summary: ReactNode;
  /** Beside the summary: the info button that explains the figures of the list. */
  info?: ReactNode;
  /** Phones: search icon → field that replaces the row while searching. Desktop: an inline field. */
  search?: { value: string; onChange: (value: string) => void; placeholder: string };
  /** Phones: current sort as text ("Marktwert ↓") → sheet; desktop sorts via the column heads. */
  sort?: { state: SortState<F>; options: readonly SortOption<F>[] };
  /** Filter icon (dot when active) → sheet with `FilterGroup`s, "Zurücksetzen" and "Fertig". */
  filter?: { activeCount: number; onReset: () => void; children: ReactNode };
  /** Mobile (< md): stick below the top bar (or sticky PageTabs) while scrolling the list (default true). */
  sticky?: boolean;
  className?: string;
  /**
   * Switch between views of the same data (Liste | Donut), always the rightmost control so it never
   * moves when a view has fewer actions.
   */
  views?: {
    value: string;
    onChange: (value: string) => void;
    options: readonly { value: string; label: string; icon: LucideIcon }[];
  };
}

const ICON_BUTTON =
  'relative inline-flex h-10 w-10 tap:h-11 tap:w-11 items-center justify-center rounded-lg text-fg-muted hover:text-fg hover:bg-surface-hover cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-accent';

/**
 * The one header above a list (AGENTS.md "List header"): count on the left, then small actions —
 * sort, search, filter, view switch — each optional. On phones sort and filter open bottom sheets
 * instead of dropdowns and search takes over the whole row while it is open; from md the search
 * field sits inline, so the filter (and its active dot) stays next to it.
 */
export function ListHeader<F extends string>({
  summary,
  info,
  search,
  sort,
  filter,
  views,
  sticky = true,
  className,
}: ListHeaderProps<F>) {
  const { t } = useTranslation();
  // Phones (< md): search is an icon that turns the row into the field; from md the field is inline.
  const fromTablet = useMediaQuery(FROM_TABLET);
  const [searchOpen, setSearching] = useState(false);
  const searching = searchOpen || Boolean(search?.value);
  const [sortOpen, setSortOpen] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const activeSort = sort?.options.find((o) => o.value === sort.state.sortBy);

  // Closing the search unmounts its field: focus goes back to the search button instead of the page.
  const refocusSearch = useRef(false);
  const closeSearch = () => {
    search?.onChange('');
    setSearching(false);
    refocusSearch.current = true;
  };

  const searchField = search && (
    <div className={cn('relative flex-1 min-w-0', summary !== null && 'md:flex-initial md:w-76')}>
      <Search className="h-4 w-4 text-fg-subtle absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
      <Input
        type="search"
        // Only when opened by a tap, not for a search kept from the last visit.
        autoFocus={!fromTablet && searchOpen}
        value={search.value}
        onChange={(e) => search.onChange(e.target.value)}
        onKeyDown={(e) => e.key === 'Escape' && (fromTablet ? search.onChange('') : closeSearch())}
        placeholder={search.placeholder}
        aria-label={search.placeholder}
        className={cn(
          'pl-9 h-11 md:h-10 text-base md:text-sm [&::-webkit-search-cancel-button]:hidden',
          fromTablet && search.value && 'pr-10',
        )}
      />
      {fromTablet && search.value && (
        <button
          type="button"
          className={cn(ICON_BUTTON, 'absolute right-0 top-1/2 -translate-y-1/2')}
          aria-label={t('list.clearSearch')}
          title={t('list.clearSearch')}
          onClick={() => search.onChange('')}
        >
          <X className="h-4 w-4" />
        </button>
      )}
    </div>
  );

  const filterButton = filter && (
    <button
      type="button"
      className={cn(ICON_BUTTON, filter.activeCount > 0 && 'text-accent')}
      aria-label={
        filter.activeCount > 0 ? t('list.filterActive', { count: filter.activeCount }) : t('list.filterList')
      }
      title={t('list.filterList')}
      onClick={() => setFilterOpen(true)}
    >
      <Filter className="h-5 w-5" />
      {filter.activeCount > 0 && (
        <span className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-accent" aria-hidden="true" />
      )}
    </button>
  );

  return (
    <div
      className={cn(
        'flex items-center gap-1 min-h-[52px] px-3.5 md:px-4 border-b border-border bg-surface',
        // The last icon, not its hit area, ends on the edge of the rows.
        summary === null && filter && !views && 'pr-1 md:pr-1.5',
        sticky && 'max-md:sticky max-md:top-[var(--folio-sticky-top,3rem)] max-md:z-[15]',
        className,
      )}
    >
      {search && searching && !fromTablet ? (
        <>
          {searchField}
          {/* Phones: the count joins once something is typed, so the placeholder has the row until then. */}
          {search.value && <span className="px-2 text-xs text-fg-muted tabular-nums whitespace-nowrap">{summary}</span>}
          {filterButton}
          <button type="button" className={ICON_BUTTON} aria-label={t('list.closeSearch')} onClick={closeSearch}>
            <X className="h-5 w-5" />
          </button>
        </>
      ) : (
        <>
          {/* Without a count the inline search field starts on the edge of the rows and takes its place. */}
          {(summary !== null || !search || !fromTablet) && (
            <div className="flex flex-1 min-w-0 items-center gap-1.5">
              <div className="min-w-0 text-[13px] text-fg-muted tabular-nums truncate">{summary}</div>
              {info}
            </div>
          )}
          {sort && activeSort && (
            <button
              type="button"
              onClick={() => setSortOpen(true)}
              aria-label={`${t('list.sort')}: ${activeSort.label}`}
              className="md:hidden inline-flex items-center gap-1 h-11 px-2 rounded-lg text-sm font-medium text-fg hover:bg-surface-hover cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-accent"
            >
              <span className="truncate max-w-[140px]">{activeSort.short ?? activeSort.label}</span>
              {activeSort.plain ? null : sort.state.sortDir === 'desc' ? (
                <ArrowDown className="h-4 w-4 text-accent shrink-0" aria-hidden="true" />
              ) : (
                <ArrowUp className="h-4 w-4 text-accent shrink-0" aria-hidden="true" />
              )}
            </button>
          )}
          {/* Desktop: the field sits inline, so search, filter and view switch work together. */}
          {search && fromTablet && searchField}
          {search && !fromTablet && (
            <button
              type="button"
              className={ICON_BUTTON}
              aria-label={t('list.search')}
              title={t('list.search')}
              onClick={() => setSearching(true)}
              ref={(el) => {
                if (el && refocusSearch.current) {
                  refocusSearch.current = false;
                  el.focus();
                }
              }}
            >
              <Search className="h-5 w-5" />
            </button>
          )}
          {filterButton}
          {views && (
            <div
              role="group"
              aria-label={t('list.view')}
              className="ml-1 inline-flex rounded-lg bg-surface-hover p-0.5"
            >
              {views.options.map((opt) => {
                const active = opt.value === views.value;
                const Icon = opt.icon;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={active}
                    aria-label={opt.label}
                    title={opt.label}
                    onClick={() => views.onChange(opt.value)}
                    className={cn(
                      'inline-flex h-9 w-9 tap:h-11 tap:w-11 items-center justify-center rounded-md cursor-pointer transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-accent',
                      active ? 'bg-accent/20 text-accent' : 'text-fg-muted hover:text-fg',
                    )}
                  >
                    <Icon className="h-4 w-4" />
                  </button>
                );
              })}
            </div>
          )}
        </>
      )}

      {sort && (
        <BottomSheet open={sortOpen} onOpenChange={setSortOpen} title={t('list.sort')} onlyBelow="tablet">
          <OptionList label={t('list.sort')}>
            {sort.options.map((opt) => {
              const active = opt.value === sort.state.sortBy;
              return (
                <OptionRow
                  key={opt.value}
                  selected={active}
                  onSelect={() => {
                    // Tapping the active field flips the direction; another field starts in its default.
                    if (active && !opt.plain) sort.state.toggleDir();
                    else {
                      sort.state.setSortField(opt.value);
                      setSortOpen(false);
                    }
                  }}
                  marker={
                    opt.plain ? undefined : sort.state.sortDir === 'desc' ? (
                      <ArrowDown className="h-5 w-5 text-accent" aria-label={t('list.descending')} />
                    ) : (
                      <ArrowUp className="h-5 w-5 text-accent" aria-label={t('list.ascending')} />
                    )
                  }
                >
                  {opt.label}
                </OptionRow>
              );
            })}
          </OptionList>
        </BottomSheet>
      )}

      {filter && (
        <BottomSheet
          open={filterOpen}
          onOpenChange={setFilterOpen}
          title={t('list.filter')}
          panel
          footer={
            <>
              <Button variant="secondary" onClick={filter.onReset}>
                {t('list.reset')}
              </Button>
              <Button onClick={() => setFilterOpen(false)}>{t('list.done')}</Button>
            </>
          }
        >
          <div className="divide-y divide-border">{filter.children}</div>
        </BottomSheet>
      )}
    </div>
  );
}

export interface FilterChip<T extends string> {
  value: T;
  label: string;
  count?: number;
}

type FilterGroupSelection<T extends string> =
  | { multiple?: false; value: T; onChange: (value: T) => void }
  /** Several chips at once; none selected means "all". */
  | { multiple: true; value: readonly T[]; onChange: (values: T[]) => void };

/** One group in the filter sheet: a label and chips, single choice or `multiple`. */
export function FilterGroup<T extends string>({
  label,
  chips,
  ...selection
}: { label: string; chips: readonly FilterChip<T>[] } & FilterGroupSelection<T>) {
  const isActive = (v: T) => (selection.multiple ? selection.value.includes(v) : selection.value === v);
  const toggle = (v: T) => {
    if (!selection.multiple) return selection.onChange(v);
    const next = selection.value.includes(v) ? selection.value.filter((x) => x !== v) : [...selection.value, v];
    selection.onChange(next);
  };
  return (
    <fieldset className="py-4 first:pt-1">
      {/* Floated: a legend in its normal place ignores the padding above it. */}
      <legend className="float-left mb-3 w-full text-sm font-medium text-fg-muted">{label}</legend>
      <div className="clear-both flex flex-wrap gap-2">
        {chips.map((chip) => {
          const active = isActive(chip.value);
          return (
            <button
              key={chip.value}
              type="button"
              aria-pressed={active}
              onClick={() => toggle(chip.value)}
              className={cn(
                'inline-flex items-center gap-1.5 h-10 tap:h-11 px-3.5 rounded-lg border text-sm cursor-pointer transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-accent',
                active
                  ? 'border-accent bg-accent/15 text-accent font-medium'
                  : 'border-border text-fg hover:bg-surface-hover',
              )}
            >
              {active && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
              {chip.label}
              {chip.count !== undefined && (
                <span className={cn('tabular-nums', active ? 'text-accent/80' : 'text-fg-subtle')}>{chip.count}</span>
              )}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}
