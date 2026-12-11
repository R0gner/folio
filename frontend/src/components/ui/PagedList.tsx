import type { KeyboardEvent, ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import { DataTable, type DataTableColumn } from '@/components/ui/DataTable';
import {
  InfiniteScrollSentinel,
  type InfiniteScrollSentinelProps,
} from '@/components/ui/InfiniteScrollSentinel';
import { EmptyState } from '@/components/ui/QueryState';
import type { SortState } from '@/hooks/useSort';
import { cn } from '@/lib/cn';

export interface MobileRow {
  /** Left side: name, badges, meta lines. */
  main: ReactNode;
  /** Right side, right-aligned: amount and its sub-line, or a row action. */
  aside?: ReactNode;
}

export interface PagedListProps<T> {
  rows: readonly T[];
  columns: DataTableColumn<T>[];
  getRowKey: (row: T) => string;
  /** Mobile card (< md). Omit to show the table on every width (narrow tables only). */
  renderMobileRow?: (row: T) => MobileRow;
  /** Sortable table headers; pair with a `SortSelect` for mobile. */
  sort?: Pick<SortState<string>, 'sortBy' | 'sortDir' | 'onSort'>;
  onRowClick?: (row: T) => void;
  /** Rows without a target stay static (default: every row is clickable when `onRowClick` is set). */
  isRowClickable?: (row: T) => boolean;
  getRowAriaLabel?: (row: T) => string;
  rowRole?: 'link' | 'button';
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
}

const activate = (e: KeyboardEvent, run: () => void) => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    run();
  }
};

/**
 * Canonical list: `DataTable` on desktop, dense cards on mobile, one row-click/keyboard
 * behaviour for both, empty state and automatic paging built in. Every list in a page uses it.
 */
export function PagedList<T>({
  rows,
  columns,
  getRowKey,
  renderMobileRow,
  sort,
  onRowClick,
  isRowClickable,
  getRowAriaLabel,
  rowRole = 'link',
  getRowClassName,
  mobileToolbar,
  pagination,
  emptyTitle,
  compact = false,
  borderedTop = false,
  className,
}: PagedListProps<T>) {
  if (rows.length === 0) {
    return emptyTitle ? <EmptyState title={emptyTitle} /> : null;
  }

  const clickable = (row: T) => Boolean(onRowClick) && (isRowClickable?.(row) ?? true);

  return (
    <div className={className}>
      <DataTable
        className={renderMobileRow ? 'hidden md:block' : undefined}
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

      {renderMobileRow && mobileToolbar && (
        <div className="md:hidden px-3.5 py-2 border-y border-border bg-surface-subtle">{mobileToolbar}</div>
      )}
      {renderMobileRow && (
        <ul
          className={cn(
            'md:hidden divide-y divide-border',
            borderedTop && !mobileToolbar && 'border-t border-border',
          )}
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
                {isClickable && (
                  <ChevronRight className="h-4 w-4 text-fg-subtle shrink-0 -ml-0.5" aria-hidden="true" />
                )}
              </li>
            );
          })}
        </ul>
      )}

      {pagination && <InfiniteScrollSentinel {...pagination} />}
    </div>
  );
}
