import { useCallback, useId, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { ChevronRight, Trash2 } from 'lucide-react';
import { useLocation } from 'react-router-dom';
import { CheckMark } from '@/components/ui/Checkbox';
import { DataTable, GROUP_ROW, ROW_FOCUS, RowLabel, type DataTableColumn, type RowGroups } from '@/components/ui/DataTable';
import { InfiniteScrollSentinel, type InfiniteScrollSentinelProps } from '@/components/ui/InfiniteScrollSentinel';
import { EmptyState } from '@/components/ui/QueryState';
import type { SortState } from '@/hooks/useSort';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { useRepeatGuard } from '@/hooks/useRepeatGuard';
import { FROM_TABLET } from '@/lib/breakpoints';
import { cn } from '@/lib/cn';
import { rowHandlers } from '@/lib/rowLink';

export interface MobileRow {
  /** Left side: name, badges, meta lines. */
  main: ReactNode;
  /** Right side, right-aligned: amount and its sub-line, or a row action. */
  aside?: ReactNode;
}

/**
 * What a row stands for (AGENTS.md "List rows"): one row = one action.
 * - `object`: opens the object's detail page (account, depot, holding, watchlist entry).
 * - `aggregate`: drills into the aggregated items (dividends per security → its Dividends tab).
 * - `event`: opens a `DetailSheet` with every field and the actions (trade, booking, backup, activity).
 * - `choice`: ticks the row for what the page does next (which entries an import takes); a row that cannot be
 *   ticked (`isRowClickable`) says why in its text.
 * - `display`: read-only, no tap, no chevron, no hover (taxonomy table).
 */
export type RowType = 'object' | 'aggregate' | 'event' | 'choice' | 'display';

type RowBehaviour<T> =
  | {
      rowType: 'choice';
      isChosen: (row: T) => boolean;
      getRowHref?: never;
      onRowClick: (row: T) => void;
      isRowClickable?: (row: T) => boolean;
      getRowAriaLabel: (row: T) => string;
      prefetchRow?: never;
    }
  | { rowType: 'display'; onRowClick?: never; getRowHref?: never; isRowClickable?: never; getRowAriaLabel?: never; prefetchRow?: never }
  | ((
      | {
          rowType: 'object' | 'aggregate';
          /**
           * The page the row leads to, for a new tab (Ctrl/Cmd+click, middle click). `undefined` only for a row
           * without an address of its own (it switches the page in place or hands something back to who asked).
           */
          getRowHref: (row: T) => string | undefined;
        }
      | { rowType: 'event'; getRowHref?: never }
    ) & {
      onRowClick: (row: T) => void;
      /** Rows without a target stay static (default: every row is clickable). */
      isRowClickable?: (row: T) => boolean;
      getRowAriaLabel: (row: T) => string;
      /** Starts loading the row's target on press, before the click lands (e.g. `usePrefetchSecurity`). */
      prefetchRow?: (row: T) => void;
    });

export type PagedListProps<T> = RowBehaviour<T> & {
  rows: readonly T[];
  columns: DataTableColumn<T>[];
  getRowKey: (row: T) => string;
  /** Mobile card (< md). Omit to show the table on every width (narrow tables only). */
  renderMobileRow?: (row: T) => MobileRow;
  /** Fixes the layout instead of the switch at md: `cards` for a matrix with more columns than the screen has room for. */
  layout?: 'table' | 'cards';
  /**
   * Rows that head a group of the rows below them (subtotals of a category): tinted, a button that folds the group.
   * `isOpen` is undefined for every other row. Without `onToggle` the groups stay open.
   */
  groups?: RowGroups<T>;
  /** Sortable table headers; phones sort via the `ListHeader` above the list. */
  sort?: Pick<SortState<string>, 'sortBy' | 'sortDir' | 'onSort'>;
  getRowClassName?: (row: T) => string | undefined;
  /** `fetchNextPage` & co. of a `useInfiniteQuery`; pages load automatically, never via a button. */
  pagination?: InfiniteScrollSentinelProps;
  emptyTitle?: string;
  /** The way on from the empty list (a button). */
  emptyAction?: ReactNode;
  compact?: boolean;
  /** Equal-width matrix layout passed to `DataTable` (`table-fixed`, tight padding from md). */
  fixedLayout?: boolean;
  /** Draws a top rule above table and cards, for lists below a section header. */
  borderedTop?: boolean;
  className?: string;
  /**
   * Quick removal (watchlist entries, classifications): swipe a card left on phones, a hover button on desktop
   * (always visible on touch screens, which cannot hover). Pass `confirm: true` when `onRemove` opens a
   * `ConfirmDialog` instead of removing optimistically, so the phone row snaps back cleanly on cancel.
   * Never on pages with swipe tabs.
   */
  removable?: { onRemove: (row: T) => void; label: (row: T) => string; confirm?: boolean };
};

/**
 * Client-side lists render this many rows first and reveal more through the same sentinel as
 * server paging. A trader's security page can hold thousands of bookings; rendering them all
 * blocked the page for seconds on a phone.
 */
const RENDER_STEP = 50;
/** Revealed rows per history entry and list, so Back restores the scroll position into a long list. */
const revealedRows = new Map<string, number>();

/**
 * Canonical list: `DataTable` on desktop, dense cards on mobile, one row-click/keyboard
 * behaviour for both (set by `rowType`), empty state and automatic paging built in.
 * Every list in a page uses it. Cells never contain links or buttons of their own.
 */
export function PagedList<T>(props: PagedListProps<T>) {
  // Render only the layout in use: half the DOM, so sheets and scroll locks stay fast on long lists.
  const fromTablet = useMediaQuery(FROM_TABLET);
  const {
    rows,
    columns,
    getRowKey,
    renderMobileRow,
    layout = fromTablet ? 'table' : 'cards',
    groups,
    sort,
    getRowClassName,
    pagination,
    emptyTitle,
    emptyAction,
    compact = false,
    fixedLayout = false,
    borderedTop = false,
    className,
    removable: removableProp,
  } = props;
  // One action per press: a double click must not open a row twice or remove the row that slid up.
  const acceptPress = useRepeatGuard();
  const windowKey = `${useLocation().key}:${useId()}`;
  const [limit, setLimit] = useState(() => revealedRows.get(windowKey) ?? RENDER_STEP);
  // New identity per step: the sentinel re-observes and keeps revealing while it is still in view.
  const revealMore = useCallback(() => {
    const next = limit + RENDER_STEP * 2;
    revealedRows.set(windowKey, next);
    setLimit(next);
  }, [limit, windowKey]);
  const windowed = !pagination && rows.length > limit;
  const shown = windowed ? rows.slice(0, limit) : rows;
  const footer: InfiniteScrollSentinelProps | undefined =
    pagination ?? (windowed ? { hasNextPage: true, isFetchingNextPage: false, fetchNextPage: revealMore } : undefined);
  if (rows.length === 0) {
    return emptyTitle ? <EmptyState title={emptyTitle} action={emptyAction} /> : null;
  }

  const behaviour = props.rowType === 'display' ? null : props;
  const rowClick = behaviour?.onRowClick;
  const isChosen = props.rowType === 'choice' ? props.isChosen : undefined;
  // Ticking several rows one after the other is no repeat, and ticking a row twice undoes itself.
  const onRowClick = rowClick && ((row: T) => (isChosen || acceptPress()) && rowClick(row));
  const removable = removableProp && {
    ...removableProp,
    onRemove: (row: T) => acceptPress() && removableProp.onRemove(row),
  };
  const isRowClickable = behaviour?.isRowClickable;
  const getRowAriaLabel = behaviour?.getRowAriaLabel;
  const prefetchRow = behaviour?.prefetchRow;
  const getRowHref = behaviour?.getRowHref;
  // Events open a sheet in place (button); objects and aggregates navigate (link).
  const rowRole = isChosen ? 'checkbox' : props.rowType === 'event' ? 'button' : 'link';
  const clickable = (row: T) => Boolean(onRowClick) && (isRowClickable?.(row) ?? true);

  const tableColumns = isChosen ? [choiceColumn(isChosen, clickable), ...columns] : columns;

  return (
    <div className={className}>
      {(layout === 'table' || !renderMobileRow) && (
        <DataTable
          data={shown as T[]}
          columns={[
            ...tableColumns,
            ...(removable ? [removeColumn(removable)] : []),
            // A matrix (`fixedLayout`) has no room to spare; its cells fill the width.
            ...(rowRole === 'link' && onRowClick && !fixedLayout ? [openColumn((row: T) => groups?.isOpen(row) === undefined && clickable(row))] : []),
          ]}
          getRowKey={getRowKey}
          sortBy={sort?.sortBy}
          sortDir={sort?.sortDir}
          onSort={sort?.onSort}
          onRowClick={onRowClick}
          getRowHref={getRowHref}
          isRowClickable={isRowClickable}
          groups={groups}
          getRowAriaLabel={getRowAriaLabel}
          onRowPointerDown={prefetchRow}
          rowRole={rowRole}
          isRowChecked={isChosen}
          getRowClassName={getRowClassName}
          compact={compact}
          fixedLayout={fixedLayout}
          borderedTop={borderedTop}
        />
      )}

      {layout === 'cards' && renderMobileRow && (
        // No `md:hidden`: the media query renders one layout, and hiding the cards by CSS first left a
        // frame with neither layout on a resize to desktop, which collapsed the page and lost the scroll.
        <ul className={cn('divide-y divide-border', borderedTop && 'border-t border-border')}>
          {shown.map((row) => {
            const { main, aside } = renderMobileRow(row);
            const open = groups?.isOpen(row);
            const isGroup = open !== undefined;
            const toggle = isGroup ? groups?.onToggle : undefined;
            const isClickable = isGroup ? Boolean(toggle) : clickable(row);
            const press = () => (toggle ? toggle(row) : onRowClick?.(row));
            // The row's role sits on a div inside the <li>, so the list keeps its list items (axe `list`).
            const rowProps: ComponentProps<'div'> = {
              role: isClickable ? (isGroup ? 'button' : rowRole) : undefined,
              'aria-expanded': toggle && open,
              'aria-checked': isClickable && !isGroup ? isChosen?.(row) : undefined,
              tabIndex: isClickable ? 0 : undefined,
              ...(isClickable && rowHandlers(isGroup ? undefined : getRowHref?.(row), press)),
              onPointerDown: isClickable && !isGroup && prefetchRow ? () => prefetchRow(row) : undefined,
              className: cn(
                'flex items-center justify-between gap-2 min-h-[52px] px-3.5 py-2.5',
                isChosen && 'gap-3',
                isClickable && cn('cursor-pointer active:bg-surface-hover focus-visible:bg-surface-hover', ROW_FOCUS),
                isGroup && GROUP_ROW,
                getRowClassName?.(row),
              ),
              children: (
                <>
                  {isChosen && <CheckMark checked={isChosen(row)} disabled={!isClickable} />}
                  <div className="min-w-0 flex-1">
                    {isClickable && <RowLabel label={getRowAriaLabel?.(row)} />}
                    {main}
                  </div>
                  {aside !== undefined && <div className="text-right shrink-0">{aside}</div>}
                  {isClickable && !isGroup && !isChosen && (
                    <ChevronRight className="h-4 w-4 text-fg-subtle shrink-0 -ml-0.5" aria-hidden="true" />
                  )}
                </>
              ),
            };
            return removable ? (
              <SwipeRow
                key={getRowKey(row)}
                row={rowProps}
                onRemove={() => removable.onRemove(row)}
                removeLabel={removable.label(row)}
                confirm={removable.confirm}
              />
            ) : (
              <li key={getRowKey(row)}>
                <div {...rowProps} />
              </li>
            );
          })}
        </ul>
      )}

      {footer && <InfiniteScrollSentinel {...footer} />}
    </div>
  );
}

/** The chevron of rows that lead to a page, as on the phone cards. */
function openColumn<T>(leadsOn: (row: T) => boolean): DataTableColumn<T> {
  return {
    id: '__open',
    header: '',
    align: 'right',
    headerClassName: '!pl-0',
    cellClassName: 'w-8 !pl-0',
    cell: (row) => leadsOn(row) && <ChevronRight className="inline-block h-4 w-4 text-fg-subtle" aria-hidden="true" />,
  };
}

function choiceColumn<T>(isChosen: (row: T) => boolean, clickable: (row: T) => boolean): DataTableColumn<T> {
  return {
    id: '__choice',
    header: '',
    cellClassName: 'w-10 !pr-0',
    headerClassName: '!pr-0',
    cell: (row) => <CheckMark checked={isChosen(row)} disabled={!clickable(row)} />,
  };
}

function removeColumn<T>(removable: NonNullable<PagedListProps<T>['removable']>): DataTableColumn<T> {
  return {
    id: '__remove',
    header: '',
    align: 'right',
    cellClassName: 'w-10 !py-0',
    cell: (row) => (
      <button
        type="button"
        aria-label={removable.label(row)}
        title={removable.label(row)}
        onClick={(e) => {
          e.stopPropagation();
          removable.onRemove(row);
        }}
        onKeyDown={(e) => e.stopPropagation()}
        className="inline-flex h-8 w-8 tap:h-11 tap:w-11 items-center justify-center rounded-md text-fg-subtle opacity-0 group-hover/row:opacity-100 pointer-coarse:opacity-100 focus-visible:opacity-100 hover:text-negative hover:bg-negative-bg transition-[opacity,color] cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-accent"
      >
        <Trash2 className="h-4 w-4" aria-hidden="true" />
      </button>
    ),
  };
}

type SwipeRowProps = { row: ComponentProps<'div'>; onRemove: () => void; removeLabel: string; confirm?: boolean };

/**
 * Phone card that can be pulled left to remove it: a red bin shows behind it; past 40 % of the
 * width it slides out and collapses (or snaps back immediately when `confirm` opens a dialog),
 * otherwise it springs back. Vertical scrolling stays native (`touch-action: pan-y`), and the
 * page-tab swipe ignores it (`data-swipe-ignore`).
 */
function SwipeRow({ row: { className, children, ...row }, onRemove, removeLabel, confirm = false }: SwipeRowProps) {
  const rowRef = useRef<HTMLLIElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const drag = useRef({ x0: 0, y0: 0, dx: 0, mode: null as 'h' | 'v' | null });

  const setX = (x: number, animate: boolean) => {
    const el = contentRef.current;
    if (!el) return;
    el.style.transition = animate ? 'transform 180ms cubic-bezier(0.32, 0.72, 0, 1)' : 'none';
    el.style.transform = x ? `translateX(${x}px)` : '';
  };

  return (
    <li
      ref={rowRef}
      data-swipe-ignore=""
      className="relative overflow-hidden touch-pan-y"
      onTouchStart={(e) => {
        drag.current = { x0: e.touches[0].clientX, y0: e.touches[0].clientY, dx: 0, mode: null };
      }}
      onTouchMove={(e) => {
        const d = drag.current;
        const dx = e.touches[0].clientX - d.x0;
        const dy = e.touches[0].clientY - d.y0;
        if (!d.mode && Math.max(Math.abs(dx), Math.abs(dy)) > 8) d.mode = Math.abs(dx) > Math.abs(dy) ? 'h' : 'v';
        if (d.mode !== 'h') return;
        d.dx = Math.min(0, dx);
        setX(d.dx, false);
      }}
      onTouchEnd={() => {
        const d = drag.current;
        if (d.mode !== 'h') return;
        const row = rowRef.current;
        const width = row?.offsetWidth ?? 1;
        if (-d.dx > width * 0.4 && row) {
          if (confirm) {
            setX(0, true);
            onRemove();
          } else {
            setX(-width, true);
            row.style.height = `${row.offsetHeight}px`;
            requestAnimationFrame(() => {
              row.style.transition = 'height 180ms ease-in 120ms';
              row.style.height = '0px';
            });
            setTimeout(onRemove, 320);
          }
        } else {
          setX(0, true);
        }
      }}
      onClickCapture={(e) => {
        // A drag is not a tap: never open the row after swiping it.
        if (drag.current.mode === 'h') {
          e.stopPropagation();
          e.preventDefault();
          drag.current.mode = null;
        }
      }}
    >
      <div className="absolute inset-0 flex items-center justify-end pr-6 bg-negative-solid text-negative-fg" aria-hidden="true">
        <Trash2 className="h-5 w-5" />
      </div>
      {/* Its own opaque layer: a tinted row (`getRowClassName`) must not let the red bin shine through. */}
      <div ref={contentRef} className="relative bg-surface">
        <div {...row} aria-description={removeLabel} className={className}>
          {children}
        </div>
      </div>
    </li>
  );
}
