import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import { cn } from '@/lib/cn';
import { rowHandlers } from '@/lib/rowLink';

/**
 * Keyboard focus of a clickable row (desktop and phone): an accent outline inside the row. Outline,
 * not ring: browsers do not reliably paint box-shadow on table rows, and it stays above the row's content.
 */
export const ROW_FOCUS =
  'focus:outline-none focus-visible:outline-solid focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent';

/**
 * A clickable row's name for screen readers. It comes first in the row's content instead of an
 * `aria-label`: an aria-label would hide the visible cells from the row's name (WCAG 2.5.3, axe
 * `label-content-name-mismatch`), so voice control could not reach a row by what it shows.
 */
export function RowLabel({ label }: { label: string | undefined }) {
  return label ? <span className="sr-only">{label} </span> : null;
}

/** Background of a row that heads a group. */
export const GROUP_ROW = 'bg-surface-subtle';

/** Background of a marked row. Opaque, because the first column stays in place and the others scroll below it. */
export const SELECTED_ROW = 'bg-[color-mix(in_srgb,var(--color-accent)_10%,var(--color-surface))]';

/** The first column while the table scrolls sideways; it takes the row's background. */
const PINNED = 'sticky left-0 z-[1] bg-inherit';
/** Its edge, once other columns are below it. */
const PINNED_EDGE = 'after:absolute after:inset-y-0 after:right-0 after:w-px after:bg-border-strong print:after:hidden';
/** The cell covers its part of the row's focus outline. */
const PINNED_FOCUS =
  'group-focus-visible/row:shadow-[inset_2px_0_0_var(--color-accent),inset_0_2px_0_var(--color-accent),inset_0_-2px_0_var(--color-accent)]';

export interface RowGroups<T> {
  isOpen: (row: T) => boolean | undefined;
  onToggle?: (row: T) => void;
}

export interface DataTableColumn<T> {
  id: string;
  header: string;
  /** What the header alone would leave open, on hover; the row's target has to say it too, for touch. */
  hint?: string;
  align?: 'left' | 'right';
  /** If set, column header becomes clickable and dispatches `onSort(sortKey)`. */
  sortKey?: string;
  headerClassName?: string;
  cellClassName?: string;
  /**
   * Secondary column: hidden below xl (1280 px), so the key figures (value, gain, amount, balance)
   * stay in view on tablets and small laptops. Only for values the row's target (detail sheet,
   * detail page, tab) also shows.
   */
  secondary?: boolean;
  /**
   * The list's name column: takes the remaining width and truncates its text (the cell content
   * uses `truncate`), so a long name never pushes the figures out of view.
   */
  fill?: boolean;
  cell: (row: T) => ReactNode;
}

/** Hides a secondary column below xl (see `DataTableColumn.secondary`). */
const SECONDARY = 'max-xl:hidden';

/** Whether columns are hidden behind the first one (`left`) and beyond the right edge (`right`). */
function useHiddenColumns(ref: RefObject<HTMLDivElement | null>): { left: boolean; right: boolean } {
  const [left, setLeft] = useState(false);
  const [right, setRight] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => {
      setLeft(el.scrollLeft > 0);
      setRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 1);
    };
    update();
    el.addEventListener('scroll', update, { passive: true });
    const observer = new ResizeObserver(update);
    observer.observe(el);
    if (el.firstElementChild) observer.observe(el.firstElementChild);
    return () => {
      el.removeEventListener('scroll', update);
      observer.disconnect();
    };
  }, [ref]);
  return { left, right };
}

export interface DataTableProps<T> {
  data: T[];
  columns: DataTableColumn<T>[];
  getRowKey: (row: T) => string;
  sortBy?: string;
  sortDir?: 'asc' | 'desc';
  onSort?: (sortKey: string) => void;
  onRowClick?: (row: T) => void;
  /** The page a row leads to, for a new tab. */
  getRowHref?: (row: T) => string | undefined;
  /** Rows without a target stay static. */
  isRowClickable?: (row: T) => boolean;
  /** Rows heading a group (see `PagedListProps.groups`). */
  groups?: RowGroups<T>;
  getRowAriaLabel?: (row: T) => string;
  /** Fires on press, before the click (prefetching the row's target). */
  onRowPointerDown?: (row: T) => void;
  rowRole?: 'link' | 'button' | 'checkbox';
  /** With `rowRole="checkbox"`: whether the row is ticked. */
  isRowChecked?: (row: T) => boolean;
  /** Extra classes per row, e.g. to mute rows that will be skipped. */
  getRowClassName?: (row: T) => string | undefined;
  compact?: boolean;
  /** Equal-width matrix layout (`table-fixed` with tight horizontal padding so 12+ columns fit from md). */
  fixedLayout?: boolean;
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
  getRowHref,
  isRowClickable,
  groups,
  getRowAriaLabel,
  onRowPointerDown,
  rowRole = 'link',
  isRowChecked,
  getRowClassName,
  compact = false,
  fixedLayout = false,
  borderedTop = false,
  className,
}: DataTableProps<T>) {
  const cellPy = compact ? 'py-2.5' : 'py-3';
  const cellPx = fixedLayout
    ? 'px-0.5 first:pl-2.5 last:pr-2.5 xl:px-2 xl:first:pl-4 xl:last:pr-4'
    : compact
      ? 'px-2.5 first:pl-4 last:pr-4'
      : 'px-4';
  const scrollRef = useRef<HTMLDivElement>(null);
  const hidden = useHiddenColumns(scrollRef);
  const pinned = hidden.left || hidden.right;

  return (
    <div className={cn('relative', borderedTop && 'border-t border-border', className)}>
      <div ref={scrollRef} className="folio-table-scroll overflow-x-auto">
        <table className={cn('w-full border-separate border-spacing-0', fixedLayout ? 'table-fixed text-xs' : 'text-sm')}>
          {/* Lists without any column heading (alerts) skip the header row instead of an empty bar. */}
          {columns.some((col) => col.header) && (
            <thead>
              <tr className="bg-surface-subtle text-xs">
                {columns.map((col, i) => {
                  const isSortable = Boolean(col.sortKey && onSort);
                  const isActive = Boolean(col.sortKey && sortBy === col.sortKey);
                  const isRight = col.align === 'right';
                  return (
                    <th
                      key={col.id}
                      scope="col"
                      title={col.hint}
                      aria-sort={isSortable ? (isActive ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none') : undefined}
                      className={cn(
                        'border-b border-border font-medium whitespace-nowrap',
                        cellPx,
                        cellPy,
                        isActive ? 'text-fg' : 'text-fg-muted',
                        isRight ? 'text-right' : 'text-left',
                        isSortable && 'tap:py-0',
                        i === 0 && pinned && PINNED,
                        i === 0 && hidden.left && PINNED_EDGE,
                        col.secondary && SECONDARY,
                        col.headerClassName,
                      )}
                    >
                      {isSortable && col.sortKey ? (
                        <button
                          type="button"
                          onClick={() => onSort?.(col.sortKey!)}
                          className={cn(
                            'inline-flex items-center gap-1 tap:min-h-11 tap:min-w-11 rounded hover:text-fg transition-[color] duration-100 cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-accent',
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
              const open = groups?.isOpen(row);
              const isGroup = open !== undefined;
              const toggle = isGroup ? groups?.onToggle : undefined;
              const clickable = isGroup ? Boolean(toggle) : Boolean(onRowClick) && (isRowClickable?.(row) ?? true);
              const press = () => (toggle ? toggle(row) : onRowClick?.(row));
              return (
                <tr
                  key={getRowKey(row)}
                  {...(clickable && rowHandlers(isGroup ? undefined : getRowHref?.(row), press))}
                  onPointerDown={clickable && !isGroup && onRowPointerDown ? () => onRowPointerDown(row) : undefined}
                  tabIndex={clickable ? 0 : undefined}
                  role={clickable ? (isGroup ? 'button' : rowRole) : undefined}
                  aria-expanded={toggle && open}
                  aria-checked={clickable && !isGroup ? isRowChecked?.(row) : undefined}
                  className={cn(
                    'group/row transition-[background-color] duration-100',
                    pinned && 'bg-surface',
                    isGroup && GROUP_ROW,
                    clickable && cn('cursor-pointer hover:bg-surface-hover focus-visible:bg-surface-hover', ROW_FOCUS),
                    getRowClassName?.(row),
                  )}
                >
                  {columns.map((col, i) => (
                    <td
                      key={col.id}
                      className={cn(
                        // Touch: every row is at least a 44 px tap target (`height` on a cell acts as min-height).
                        'border-b border-border group-last/row:border-b-0 tap:h-11',
                        cellPx,
                        cellPy,
                        col.align === 'right' ? 'text-right' : 'text-left',
                        col.secondary && SECONDARY,
                        col.fill && 'w-full max-w-0',
                        i === 0 && pinned && cn(PINNED, clickable && PINNED_FOCUS),
                        i === 0 && hidden.left && PINNED_EDGE,
                        col.cellClassName,
                      )}
                    >
                      {i === 0 && clickable && <RowLabel label={getRowAriaLabel?.(row)} />}
                      {col.cell(row)}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {/* Safety net when the columns still do not fit: a soft shadow on the right edge says "scroll". */}
      <div
        aria-hidden="true"
        className={cn(
          'pointer-events-none print:hidden absolute inset-y-0 right-0 w-6 bg-linear-to-l from-black/10 to-transparent transition-opacity duration-150 dark:from-black/50',
          hidden.right ? 'opacity-100' : 'opacity-0',
        )}
      />
    </div>
  );
}
