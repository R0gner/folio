import { useCallback, useState } from 'react';
import type { Pagination } from '@/hooks/usePagedRows';

const STEP = 50;

/**
 * Client-side list outside a `PagedList` (pickers in sheets): shows the first 50 rows and reveals more
 * through an `InfiniteScrollSentinel` as the user nears the end. Pass a new `resetKey` (the search
 * text) to start from the top again.
 */
export function useRevealedRows<T>(rows: readonly T[], resetKey: string): { shown: readonly T[]; sentinel: Pagination } {
  const [state, setState] = useState({ key: resetKey, limit: STEP });
  const limit = state.key === resetKey ? state.limit : STEP;
  const reveal = useCallback(() => setState({ key: resetKey, limit: limit + STEP * 2 }), [resetKey, limit]);
  return {
    shown: rows.length > limit ? rows.slice(0, limit) : rows,
    sentinel: { hasNextPage: rows.length > limit, isFetchingNextPage: false, fetchNextPage: reveal },
  };
}
