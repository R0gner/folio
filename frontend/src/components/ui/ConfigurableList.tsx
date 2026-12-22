import { useMemo, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { DataTableColumn } from '@/components/ui/DataTable';
import { ListHeader, type ListHeaderProps } from '@/components/ui/ListHeader';
import { PagedList, type PagedListProps } from '@/components/ui/PagedList';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { usePersistentState } from '@/hooks/usePersistentState';
import { sortByValue, type SortDir } from '@/hooks/useSort';
import { FROM_TABLET } from '@/lib/breakpoints';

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

const OWN_ORDER = '';
const firstDir = (by: string): SortDir => (by === 'name' ? 'asc' : 'desc');

const isSortChoice = (v: unknown): boolean => {
  const s = v as SortChoice | null;
  return s === null || (typeof s?.by === 'string' && (s.dir === 'asc' || s.dir === 'desc'));
};

/**
 * `PagedList` whose value columns the user picks and orders (`columnIds`, from a `ColumnsEditor`). The
 * name column stays first. Column heads sort: a click sorts (numbers largest first, text A–Z), the next
 * one flips, the third returns to the list's own order. Phones show the first two columns on the card and
 * sort through a `ListHeader` with `summary` on its left; `header` adds search and filter and shows it everywhere.
 * `byName`: the list's own order is the one by name, so it reads as that and not as an order the user made.
 */
export function ConfigurableList<T>({
  rows,
  fixed,
  defs,
  columnIds,
  sortKey,
  summary,
  header,
  byName = false,
  oneColumn = false,
  ...list
}: ListProps<T> & {
  rows: readonly T[];
  fixed: FixedColumn<T>;
  defs: readonly ColumnDef<T>[];
  columnIds: readonly string[];
  /** Keeps the sort for the session under this key. */
  sortKey: string;
  /** The row count, left in the phone's list header. */
  summary: ReactNode;
  header?: Pick<ListHeaderProps<string>, 'search' | 'filter'>;
  /** `rows` come sorted by name. */
  byName?: boolean;
  /** Little room, e.g. beside a mask: only the column the list is sorted by, else the first one. */
  oneColumn?: boolean;
}) {
  const { t } = useTranslation();
  const fromTablet = useMediaQuery(FROM_TABLET);
  const [sort, setSort] = usePersistentState<SortChoice | null>(sortKey, null, { isValid: isSortChoice });
  const sortedBy = sort?.by;
  const shown = useMemo(() => {
    const chosen = columnIds.map((id) => defs.find((d) => d.id === id)).filter((d): d is ColumnDef<T> => Boolean(d));
    return oneColumn ? [chosen.find((d) => d.id === sortedBy) ?? chosen[0]].filter(Boolean) : chosen;
  }, [columnIds, defs, oneColumn, sortedBy]);

  const columns = useMemo<DataTableColumn<T>[]>(
    () => [
      { id: 'name', header: fixed.header, fill: true, cellClassName: 'min-w-36 lg:min-w-52', sortKey: 'name', cell: fixed.cell },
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
    return sortByValue(rows, get, sort.dir);
  }, [rows, sort, fixed, shown]);

  const ownOrder: SortChoice | null = byName ? { by: 'name', dir: 'asc' } : null;
  const shownSort = sort ?? ownOrder;
  const onSort = (key: string) =>
    setSort((stored) => {
      const s = stored ?? ownOrder;
      const first = firstDir(key);
      if (s?.by !== key) return { by: key, dir: first };
      return s.dir === first ? { by: key, dir: first === 'asc' ? 'desc' : 'asc' } : null;
    });

  // The list's own order is a choice like any other here; a column that is hidden now sorts nothing.
  const phoneOptions = [
    ...(byName ? [] : [{ value: OWN_ORDER, label: t('list.ownOrder'), plain: true }]),
    { value: 'name', label: fixed.header },
    ...shown.filter((d) => d.sortValue).map((d) => ({ value: d.id, label: d.label })),
  ];
  const phoneSort = {
    sortBy: shownSort && phoneOptions.some((o) => o.value === shownSort.by) ? shownSort.by : byName ? 'name' : OWN_ORDER,
    sortDir: shownSort?.dir ?? 'desc',
    onSort,
    setSortField: (by: string) => setSort(by === OWN_ORDER ? null : { by, dir: firstDir(by) }),
    toggleDir: () => setSort(shownSort && { ...shownSort, dir: shownSort.dir === 'desc' ? 'asc' : 'desc' }),
  };

  const [primary, secondary] = shown;
  return (
    <>
      {(header || (!fromTablet && rows.length > 0)) && (
        <ListHeader
          {...header}
          className={header ? undefined : 'border-t'}
          summary={summary}
          sort={rows.length > 1 ? { state: phoneSort, options: phoneOptions } : undefined}
        />
      )}
      <PagedList
        {...list}
        borderedTop={fromTablet && !header && list.borderedTop}
        rows={sorted}
        columns={columns}
        sort={{ sortBy: shownSort?.by ?? '', sortDir: shownSort?.dir ?? 'desc', onSort }}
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
    </>
  );
}
