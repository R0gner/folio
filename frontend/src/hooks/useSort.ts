import { useCallback, useMemo } from 'react';
import { usePersistentState } from '@/hooks/usePersistentState';

export type SortDir = 'asc' | 'desc';

export interface SortState<F extends string> {
  sortBy: F;
  sortDir: SortDir;
  /** Table header click: same column flips the direction, a new column starts in its default direction. */
  onSort: (key: string) => void;
  /** Mobile `SortSelect`: switch field, starting in its default direction. */
  setSortField: (field: F) => void;
  toggleDir: () => void;
}

export interface SortStateOptions<F extends string> {
  /** What the list can sort by now; sorted by anything else (a hidden column), it is back at `initial`. */
  fields: readonly F[];
  initial: F;
  initialDir?: SortDir;
  /** Text-like fields start ascending (A→Z); everything else starts descending (largest first). */
  ascending?: readonly F[];
  /** Keeps the choice for the session under this key. */
  persistKey?: string;
}

const NO_FIELDS: readonly never[] = [];

const flipped = <S extends { sortDir: SortDir }>(s: S): S => ({ ...s, sortDir: s.sortDir === 'desc' ? 'asc' : 'desc' });

/** The one sort-state rule for every sortable list. */
export function useSortState<F extends string>({
  fields,
  initial,
  initialDir = 'desc',
  ascending = NO_FIELDS,
  persistKey,
}: SortStateOptions<F>): SortState<F> {
  const [state, setState] = usePersistentState<{ sortBy: F; sortDir: SortDir }>(
    persistKey ?? null,
    { sortBy: initial, sortDir: initialDir },
    {
      isValid: (v) => {
        const s = v as { sortBy?: unknown; sortDir?: unknown } | null;
        return (
          typeof s?.sortBy === 'string' &&
          (fields as readonly string[]).includes(s.sortBy) &&
          (s.sortDir === 'asc' || s.sortDir === 'desc')
        );
      },
    },
  );

  const current = useCallback(
    (s: { sortBy: F; sortDir: SortDir }) => (fields.includes(s.sortBy) ? s : { sortBy: initial, sortDir: initialDir }),
    [fields, initial, initialDir],
  );
  const { sortBy, sortDir } = current(state);

  const defaultDir = useCallback(
    (field: F): SortDir => (ascending.includes(field) ? 'asc' : 'desc'),
    [ascending],
  );

  const setSortField = useCallback(
    (field: F) => setState({ sortBy: field, sortDir: defaultDir(field) }),
    [setState, defaultDir],
  );

  const toggleDir = useCallback(
    () => setState((s) => flipped(current(s))),
    [setState, current],
  );

  const onSort = useCallback(
    (key: string) => {
      const field = key as F;
      setState((s) => {
        const now = current(s);
        return now.sortBy === field ? flipped(now) : { sortBy: field, sortDir: defaultDir(field) };
      });
    },
    [setState, current, defaultDir],
  );

  return { sortBy, sortDir, onSort, setSortField, toggleDir };
}

export type Comparator<T> = (a: T, b: T) => number;

/** Ascending comparator on a numeric field; `null`/`undefined` sort as `missing` (default 0). */
export function byNumber<T>(get: (row: T) => number | null | undefined, missing = 0): Comparator<T> {
  return (a, b) => (get(a) ?? missing) - (get(b) ?? missing);
}

/** Ascending comparator on a text field (also ISO dates); missing values sort first. */
export function byText<T>(get: (row: T) => string | null | undefined): Comparator<T> {
  return (a, b) => (get(a) ?? '').localeCompare(get(b) ?? '');
}

/** Sorted copy of `rows` by a value of each; rows without one come last in both directions. */
export function sortByValue<T>(rows: readonly T[], get: (row: T) => number | string | null, dir: SortDir): T[] {
  const factor = dir === 'asc' ? 1 : -1;
  return rows
    .map((row) => ({ row, value: get(row) }))
    .sort(({ value: x }, { value: y }) => {
      if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
      return factor * (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y)));
    })
    .map(({ row }) => row);
}

/** Sorted copy of `rows`; `useSortedRows` for a component's one list. */
function sortRows<T, F extends string>(
  rows: readonly T[],
  { sortBy, sortDir }: Pick<SortState<F>, 'sortBy' | 'sortDir'>,
  comparators: Record<F, Comparator<T>>,
  tiebreak?: Comparator<T>,
): T[] {
  const dir = sortDir === 'asc' ? 1 : -1;
  const cmp = comparators[sortBy];
  return rows.slice().sort((a, b) => cmp(a, b) * dir || (tiebreak ? tiebreak(a, b) : 0));
}

/**
 * Client-side sorting for lists the backend returns whole. Keep `comparators` and `tiebreak`
 * at module level so the memo holds.
 */
export function useSortedRows<T, F extends string>(
  rows: readonly T[] | undefined,
  sort: Pick<SortState<F>, 'sortBy' | 'sortDir'>,
  comparators: Record<F, Comparator<T>>,
  tiebreak?: Comparator<T>,
): T[] {
  const { sortBy, sortDir } = sort;
  return useMemo(
    () => sortRows(rows ?? [], { sortBy, sortDir }, comparators, tiebreak),
    [rows, sortBy, sortDir, comparators, tiebreak],
  );
}
