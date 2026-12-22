import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useQueryClient, type Query } from '@tanstack/react-query';
import { LiveContext, useLiveReport } from '@/hooks/useLive';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { mergeScopes, type LiveScope } from '@/lib/liveQuotes';

/**
 * Keeps live quotes coming while the app is visible, with one request for all pages, and reloads the reports valued
 * with them (`meta.live`) once a quote changed. The reports stay the only source of every figure.
 */
export function LiveProvider({ children }: { children: ReactNode }) {
  const { filter } = usePortfolio();
  const queryClient = useQueryClient();
  const [scopes, setScopes] = useState<readonly LiveScope[]>([]);
  const addScope = useCallback((scope: LiveScope) => {
    setScopes((current) => [...current, scope]);
    return () => setScopes((current) => current.filter((s) => s !== scope));
  }, []);
  const { report, loading } = useLiveReport(filter, useMemo(() => mergeScopes(scopes), [scopes]));
  /** By file: the version its reports were loaded with. */
  const known = useRef(new Map<string, number>());

  const fileId = report?.fileId;
  const version = report?.version;
  useEffect(() => {
    if (fileId === undefined || version === undefined) return;
    const before = known.current.get(fileId);
    known.current.set(fileId, version);
    // Nothing to reload at first: the server gives reports the quotes it has, whichever answer comes first.
    if (before === undefined || before === version) return;
    const predicate = (q: Query) => q.meta?.live === true && q.queryKey[1] === fileId;
    // A report still on its first load is not started again by an invalidation, and may have missed the new quotes.
    const loading = queryClient.getQueryCache().findAll({ predicate, fetchStatus: 'fetching' }).filter((q) => q.state.data === undefined);
    void queryClient.invalidateQueries({ predicate }).then(() => {
      if (loading.length > 0) return queryClient.invalidateQueries({ predicate: (q) => loading.includes(q) });
    });
  }, [queryClient, fileId, version]);

  const value = useMemo(() => ({ report, loading, addScope }), [report, loading, addScope]);
  return <LiveContext.Provider value={value}>{children}</LiveContext.Provider>;
}
