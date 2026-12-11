import type { KeyboardEvent, ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import { DataTable, type DataTableColumn } from '@/components/ui/DataTable';
import { InfiniteScrollSentinel, type InfiniteScrollSentinelProps } from '@/components/ui/InfiniteScrollSentinel';
import { EmptyState } from '@/components/ui/QueryState';
import type { SortState } from '@/hooks/useSort';
import { DESKTOP_QUERY, useMediaQuery } from '@/hooks/useMediaQuery';
import { cn } from '@/lib/cn';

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
 * - `event`: opens a `DetailSheet` with every field and the actions (trade, booking, backup).
 * - `display`: read-only, no tap, no chevron, no hover (activity log).
 */
export type RowType = 'object' | 'aggregate' | 'event' | 'display';

type RowBehaviour<T> =
  | { rowType: 'display'; onRowClick?: never; isRowClickable?: never; getRowAriaLabel?: never }
  | {
      rowType: Exclude<RowType, 'display'>;
      onRowClick: (row: T) => void;
      /** Rows without a target stay static (default: every row is clickable). */
      isRowClickable?: (row: T) => boolean;
      getRowAriaLabel: (row: T) => string;
    };

export type PagedListProps<T> = RowBehaviour<T> & {
  rows: readonly T[];
  columns: DataTableColumn<T>[];
  getRowKey: (row: T) => string;
  /** Mobile card (< md). Omit to show the table on every width (narrow tables only). */
  renderMobileRow?: (row: T) => MobileRow;
  /** Sortable table headers; pair with a `SortSelect` for mobile. */
  sort?: Pick<SortState<string>, 'sortBy' | 'sortDir' | 'onSort'>;
  getRowClassName?: (row: T) => string | undefined;
  /** Bar above the mobile cards, e.g. a `SortSelect` when the page header has no room for it. */
  mobileToolbar?: ReactNode;
  /** `fetchNextPage` & co. of a `useInfiniteQuery`; pages load automatically, never via a button. */
  pagination?: InfiniteScrollSentinelProps;
  emptyTitle?: string;
  compact?: boolean;
  /** Draws a top rule above table and cards, for lists below a section header. */
  borderedTop?: boolean;
  className?: string;
};

const activate = (e: KeyboardEvent, run: () => void) => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    run();
  }
};

/**
 * Canonical list: `DataTable` on desktop, dense cards on mobile, one row-click/keyboard
 * behaviour for both (set by `rowType`), empty state and automatic paging built in.
 * Every list in a page uses it. Cells never contain links or buttons of their own.
 */
export function PagedList<T>(props: PagedListProps<T>) {
  // Render only the layout in use: half the DOM, so sheets and scroll locks stay fast on long lists.
  const desktop = useMediaQuery(DESKTOP_QUERY);
  const {
    rows,
    columns,
    getRowKey,
    renderMobileRow,
    sort,
    getRowClassName,
    mobileToolbar,
    pagination,
    emptyTitle,
    compact = false,
    borderedTop = false,
    className,
  } = props;
  if (rows.length === 0) {
    return emptyTitle ? <EmptyState title={emptyTitle} /> : null;
  }

  const behaviour = props.rowType === 'display' ? null : props;
  const onRowClick = behaviour?.onRowClick;
  const isRowClickable = behaviour?.isRowClickable;
  const getRowAriaLabel = behaviour?.getRowAriaLabel;
  // Events open a sheet in place (button); objects and aggregates navigate (link).
  const rowRole = props.rowType === 'event' ? 'button' : 'link';
  const clickable = (row: T) => Boolean(onRowClick) && (isRowClickable?.(row) ?? true);

  return (
    <div className={className}>
      {(desktop || !renderMobileRow) && (
        <DataTable
          data={rows as T[]}
          columns={columns}
          getRowKey={getRowKey}
          sortBy={sort?.sortBy}
          sortDir={sort?.sortDir}
          onSort={sort?.onSort}
          onRowClick={onRowClick}
          isRowClickable={isRowClickable}
          getRowAriaLabel={getRowAriaLabel}
          rowRole={rowRole}
          getRowClassName={getRowClassName}
          compact={compact}
          borderedTop={borderedTop}
        />
      )}

      {!desktop && renderMobileRow && mobileToolbar && (
        <div className="md:hidden px-3.5 py-2 border-y border-border bg-surface-subtle">{mobileToolbar}</div>
      )}
      {!desktop && renderMobileRow && (
        <ul
          className={cn('md:hidden divide-y divide-border', borderedTop && !mobileToolbar && 'border-t border-border')}
        >
          {rows.map((row) => {
            const { main, aside } = renderMobileRow(row);
            const isClickable = clickable(row);
            return (
              <li
                key={getRowKey(row)}
                role={isClickable ? rowRole : undefined}
                tabIndex={isClickable ? 0 : undefined}
                aria-label={isClickable ? getRowAriaLabel?.(row) : undefined}
                onClick={isClickable ? () => onRowClick?.(row) : undefined}
                onKeyDown={isClickable ? (e) => activate(e, () => onRowClick?.(row)) : undefined}
                className={cn(
                  'flex items-center justify-between gap-2 min-h-[52px] px-3.5 py-2.5',
                  isClickable &&
                    'cursor-pointer active:bg-surface-hover focus:outline-none focus-visible:bg-surface-hover',
                  getRowClassName?.(row),
                )}
              >
                <div className="min-w-0 flex-1">{main}</div>
                {aside !== undefined && <div className="text-right shrink-0">{aside}</div>}
                {isClickable && <ChevronRight className="h-4 w-4 text-fg-subtle shrink-0 -ml-0.5" aria-hidden="true" />}
              </li>
            );
          })}
        </ul>
      )}

      {pagination && <InfiniteScrollSentinel {...pagination} />}
    </div>
  );
}
