import { useMemo } from 'react';
import type { InfiniteData, UseInfiniteQueryResult } from '@tanstack/react-query';

/** Paging state of a `useInfiniteQuery`, consumed by `PagedList` / `InfiniteScrollSentinel`. */
export interface Pagination {
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  fetchNextPage: () => unknown;
  /** The last next-page fetch failed: loaded rows stay, the list end offers a retry. */
  isFetchNextPageError?: boolean;
  error?: unknown;
}

/**
 * Flattens a `useInfiniteQuery` into the rows and `pagination` props a `PagedList` takes.
 * Keep `select` at module level so the memo holds.
 */
export function usePagedRows<P, R>(
  query: UseInfiniteQueryResult<InfiniteData<P>>,
  select: (page: P) => readonly R[],
): { rows: R[]; firstPage: P | undefined; pagination: Pagination } {
  const { data, hasNextPage, isFetchingNextPage, fetchNextPage, isFetchNextPageError, error } = query;
  const rows = useMemo(() => data?.pages.flatMap((p) => select(p)) ?? [], [data, select]);
  return {
    rows,
    firstPage: data?.pages[0],
    pagination: { hasNextPage, isFetchingNextPage, fetchNextPage, isFetchNextPageError, error },
  };
}
