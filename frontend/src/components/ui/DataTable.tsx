import type { ReactNode } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import { cn } from '@/lib/cn';

/**
 * Keyboard focus of a clickable row (desktop and phone): an accent outline inside the row. Outline,
 * not ring: browsers do not reliably paint box-shadow on table rows, and it stays above the row's content.
 */
export const ROW_FOCUS =
  'focus:outline-none focus-visible:outline-solid focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent';

export interface DataTableColumn<T> {
  id: string;
  header: string;
  align?: 'left' | 'right';
  /** If set, column header becomes clickable and dispatches `onSort(sortKey)`. */
  sortKey?: string;
  headerClassName?: string;
  cellClassName?: string;
  cell: (row: T) => ReactNode;
}

export interface DataTableProps<T> {
  data: T[];
  columns: DataTableColumn<T>[];
  getRowKey: (row: T) => string;
  sortBy?: string;
  sortDir?: 'asc' | 'desc';
  onSort?: (sortKey: string) => void;
  onRowClick?: (row: T) => void;
  /** Rows without a target stay static. */
  isRowClickable?: (row: T) => boolean;
  getRowAriaLabel?: (row: T) => string;
  /** Fires on press, before the click (prefetching the row's target). */
  onRowPointerDown?: (row: T) => void;
  rowRole?: 'link' | 'button';
  /** Extra classes per row, e.g. to mute rows that will be skipped. */
  getRowClassName?: (row: T) => string | undefined;
  compact?: boolean;
  borderedTop?: boolean;
  className?: string;
}

/**
 * Desktop table behind `PagedList` (pages use `PagedList`, not this directly).
 * Uses `border-separate border-spacing-0` + static `border-b border-border` on `<td>`
 * and `transition-[background-color]` on `<tr>` so reordering rows during sort toggles
 * NEVER flashes white borders (no `divide-y` + `transition-colors` border-color interpolation).
 */
export function DataTable<T>({
  data,
  columns,
  getRowKey,
  sortBy,
  sortDir = 'desc',
  onSort,
  onRowClick,
  isRowClickable,
  getRowAriaLabel,
  onRowPointerDown,
  rowRole = 'link',
  getRowClassName,
  compact = false,
  borderedTop = false,
  className,
}: DataTableProps<T>) {
  const cellPy = compact ? 'py-2.5' : 'py-3';
  const cellPx = compact ? 'px-2.5 first:pl-4 last:pr-4' : 'px-4';

  return (
    <div className={cn('overflow-x-auto', borderedTop && 'border-t border-border', className)}>
      <table className="w-full text-sm border-separate border-spacing-0">
        {/* Lists without any column heading (alerts) skip the header row instead of an empty bar. */}
        {columns.some((col) => col.header) && (
          <thead>
            <tr className="bg-surface-subtle text-xs">
              {columns.map((col) => {
                const isSortable = Boolean(col.sortKey && onSort);
                const isActive = Boolean(col.sortKey && sortBy === col.sortKey);
                const isRight = col.align === 'right';
                return (
                  <th
                    key={col.id}
                    scope="col"
                    aria-sort={isSortable ? (isActive ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none') : undefined}
                    className={cn(
                      'border-b border-border font-medium whitespace-nowrap',
                      cellPx,
                      cellPy,
                      isActive ? 'text-fg' : 'text-fg-muted',
                      isRight ? 'text-right' : 'text-left',
                      col.headerClassName,
                    )}
                  >
                    {isSortable && col.sortKey ? (
                      <button
                        type="button"
                        onClick={() => onSort?.(col.sortKey!)}
                        className={cn(
                          'inline-flex items-center gap-1 rounded hover:text-fg transition-[color] duration-100 cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-accent',
                          isRight && 'flex-row-reverse',
                        )}
                      >
                        <span>{col.header}</span>
                        {isActive ? (
                          sortDir === 'asc' ? (
                            <ArrowUp className="h-3.5 w-3.5 text-accent shrink-0" />
                          ) : (
                            <ArrowDown className="h-3.5 w-3.5 text-accent shrink-0" />
                          )
                        ) : (
                          <ArrowUpDown className="h-3 w-3 opacity-50 shrink-0" />
                        )}
                      </button>
                    ) : (
                      <span>{col.header}</span>
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
        )}
        <tbody>
          {data.map((row) => {
            const clickable = Boolean(onRowClick) && (isRowClickable?.(row) ?? true);
            return (
              <tr
                key={getRowKey(row)}
                onClick={clickable ? () => onRowClick?.(row) : undefined}
                onPointerDown={clickable && onRowPointerDown ? () => onRowPointerDown(row) : undefined}
                onKeyDown={
                  clickable
                    ? (e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onRowClick?.(row);
                        }
                      }
                    : undefined
                }
                tabIndex={clickable ? 0 : undefined}
                role={clickable ? rowRole : undefined}
                aria-label={clickable ? getRowAriaLabel?.(row) : undefined}
                className={cn(
                  'group/row transition-[background-color] duration-100',
                  clickable && cn('cursor-pointer hover:bg-surface-hover focus-visible:bg-surface-hover', ROW_FOCUS),
                  getRowClassName?.(row),
                )}
              >
                {columns.map((col) => (
                  <td
                    key={col.id}
                    className={cn(
                      'border-b border-border group-last/row:border-b-0',
                      cellPx,
                      cellPy,
                      col.align === 'right' ? 'text-right' : 'text-left',
                      col.cellClassName,
                    )}
                  >
                    {col.cell(row)}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
