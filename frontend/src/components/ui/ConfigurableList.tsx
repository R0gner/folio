import { useMemo, type ReactNode } from 'react';
import type { DataTableColumn } from '@/components/ui/DataTable';
import { PagedList, type PagedListProps } from '@/components/ui/PagedList';
import { usePersistentState } from '@/hooks/usePersistentState';
import type { SortDir } from '@/hooks/useSort';

/** One column a user can show, hide and move (see `ColumnsEditor`). */
export interface ColumnDef<T> {
  id: string;
  /** Full name in the columns editor ("Kursänderung 1 Jahr"). */
  label: string;
  /** Chip text in the columns editor, inside its group ("1J"); defaults to `label`. */
  short?: string;
  /** Table head, short ("1J"). */
  header: string;
  /** Group heading in the columns editor ("Kursänderung"). */
  group: string;
  /** Desktop cell. */
  cell: (row: T) => ReactNode;
  /** One-line value for the phone card (the first two configured columns show there). */
  compact: (row: T) => ReactNode;
  /** Makes the column head sort the list; `null` sorts last. */
  sortValue?: (row: T) => number | string | null;
}

/** The leading column every configuration keeps (name). */
export interface FixedColumn<T> {
  header: string;
  cell: (row: T) => ReactNode;
  /** Phone card, left side. */
  mobile: (row: T) => ReactNode;
  sortValue: (row: T) => string;
}

type ListProps<T> = PagedListProps<T> extends infer P ? (P extends unknown ? Omit<P, 'columns' | 'renderMobileRow' | 'sort' | 'rows'> : never) : never;

interface SortChoice {
  by: string;
  dir: SortDir;
}

const isSortChoice = (v: unknown): boolean => {
  const s = v as SortChoice | null;
  return s === null || (typeof s?.by === 'string' && (s.dir === 'asc' || s.dir === 'desc'));
};

/**
 * `PagedList` whose value columns the user picks and orders (`columnIds`, from a `ColumnsEditor`). The
 * name column stays first. Column heads sort: a click sorts (numbers largest first, text A–Z), the next
 * one flips, the third returns to the list's own order. Phones show the first two columns on the card.
 */
export function ConfigurableList<T>({
  rows,
  fixed,
  defs,
  columnIds,
  sortKey,
  ...list
}: ListProps<T> & {
  rows: readonly T[];
  fixed: FixedColumn<T>;
  defs: readonly ColumnDef<T>[];
  columnIds: readonly string[];
  /** Keeps the sort for the session under this key. */
  sortKey: string;
}) {
  const [sort, setSort] = usePersistentState<SortChoice | null>(sortKey, null, { isValid: isSortChoice });
  const shown = useMemo(
    () => columnIds.map((id) => defs.find((d) => d.id === id)).filter((d): d is ColumnDef<T> => Boolean(d)),
    [columnIds, defs],
  );

  const columns = useMemo<DataTableColumn<T>[]>(
    () => [
      { id: 'name', header: fixed.header, fill: true, sortKey: 'name', cell: fixed.cell },
      ...shown.map(
        (d): DataTableColumn<T> => ({
          id: d.id,
          header: d.header,
          align: 'right',
          sortKey: d.sortValue ? d.id : undefined,
          cellClassName: 'tabular-nums whitespace-nowrap',
          cell: d.cell,
        }),
      ),
    ],
    [fixed, shown],
  );

  const sorted = useMemo(() => {
    if (!sort) return rows;
    const get = sort.by === 'name' ? fixed.sortValue : shown.find((d) => d.id === sort.by)?.sortValue;
    if (!get) return rows;
    const factor = sort.dir === 'asc' ? 1 : -1;
    return [...rows].sort((a, b) => {
      const x = get(a);
      const y = get(b);
      if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
      return factor * (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y)));
    });
  }, [rows, sort, fixed, shown]);

  const onSort = (key: string) =>
    setSort((s) => {
      const first: SortDir = key === 'name' ? 'asc' : 'desc';
      if (s?.by !== key) return { by: key, dir: first };
      return s.dir === first ? { by: key, dir: first === 'asc' ? 'desc' : 'asc' } : null;
    });

  const [primary, secondary] = shown;
  return (
    <PagedList
      {...list}
      rows={sorted}
      columns={columns}
      sort={{ sortBy: sort?.by ?? '', sortDir: sort?.dir ?? 'desc', onSort }}
      renderMobileRow={(row) => ({
        main: fixed.mobile(row),
        aside: primary && (
          <>
            <div className="text-sm font-semibold tabular-nums text-fg">{primary.compact(row)}</div>
            {secondary && <div className="text-[11px] tabular-nums">{secondary.compact(row)}</div>}
          </>
        ),
      })}
    />
  );
}
