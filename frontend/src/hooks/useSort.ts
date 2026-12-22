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
  fields: readonly F[];
  initial: F;
  initialDir?: SortDir;
  /** Text-like fields start ascending (A→Z); everything else starts descending (largest first). */
  ascending?: readonly F[];
  /** Keeps the choice for the session under this key. */
  persistKey?: string;
}

const NO_FIELDS: readonly never[] = [];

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

  const defaultDir = useCallback(
    (field: F): SortDir => (ascending.includes(field) ? 'asc' : 'desc'),
    [ascending],
  );

  const setSortField = useCallback(
    (field: F) => setState({ sortBy: field, sortDir: defaultDir(field) }),
    [setState, defaultDir],
  );

  const toggleDir = useCallback(
    () => setState((s) => ({ ...s, sortDir: s.sortDir === 'desc' ? 'asc' : 'desc' })),
    [setState],
  );

  const onSort = useCallback(
    (key: string) => {
      const field = key as F;
      setState((s) =>
        s.sortBy === field
          ? { ...s, sortDir: s.sortDir === 'desc' ? 'asc' : 'desc' }
          : { sortBy: field, sortDir: defaultDir(field) },
      );
    },
    [setState, defaultDir],
  );

  return { sortBy: state.sortBy, sortDir: state.sortDir, onSort, setSortField, toggleDir };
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

/** Sorted copy of `rows`; `useSortedRows` for a component's one list. */
export function sortRows<T, F extends string>(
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
