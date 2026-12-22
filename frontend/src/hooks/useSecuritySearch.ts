import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/api/client';
import type { SecurityHitReport } from '@/api/types';
import { MIN_SEARCH_LENGTH, mergeReport, type PreviewResult, type SearchView } from '@/lib/securitySearch';
import { useAuth } from './useAuth';
import { usePortfolio } from './usePortfolioContext';
import { ONLINE_SEARCH_KEY } from './useQueries';

/** Every request asks other hosts, so an answer is kept for a while (the server caches them too). */
const ONLINE_STALE_TIME = 5 * 60_000;

/**
 * Online search as the sources answer: the first answer shows at once, then each further one is awaited (long
 * poll) and merged into the rows on screen. A new text or leaving the page cancels the running request.
 */
export function useSecuritySearchQuery(text: string) {
  const { selectedFileId } = usePortfolio();
  const { authenticated } = useAuth();
  const queryClient = useQueryClient();
  const queryKey = [ONLINE_SEARCH_KEY, selectedFileId, 'text', text];
  return useQuery({
    queryKey,
    queryFn: async ({ signal }) => {
      const first = await api.searchSecurities(selectedFileId!, text, undefined, signal);
      let answered = first.answered;
      let view = mergeReport(queryClient.getQueryData<SearchView>(queryKey), first);
      while (!view.complete) {
        queryClient.setQueryData(queryKey, view);
        try {
          const report = await api.searchSecurities(selectedFileId!, text, answered, signal);
          answered = report.answered;
          view = mergeReport(view, report);
        } catch (e) {
          // What is on screen stays usable when the connection drops half way.
          if (signal.aborted || view.hits.length === 0) throw e;
          view = { ...view, complete: true };
        }
      }
      return view;
    },
    enabled: text.length >= MIN_SEARCH_LENGTH && Boolean(selectedFileId) && authenticated,
    // A search left half way (a hit opened while sources were still answering) goes on when its list is shown again.
    staleTime: (query) => (query.state.data?.complete ? ONLINE_STALE_TIME : 0),
    // The rows of the text before stay until the first answer, but never those of another file.
    placeholderData: (previous, query) => (query?.queryKey[1] === selectedFileId ? previous : undefined),
  });
}

/** One hit with all venues and quote sources; until it is there, what the search list knew about it. */
export function useSearchHitQuery(key: string) {
  const { selectedFileId } = usePortfolio();
  const { authenticated } = useAuth();
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: [ONLINE_SEARCH_KEY, selectedFileId, 'hit', key],
    queryFn: ({ signal }) => api.getSearchHit(selectedFileId!, key, signal),
    enabled: Boolean(selectedFileId) && authenticated,
    staleTime: ONLINE_STALE_TIME,
    placeholderData: (): SecurityHitReport | undefined => {
      const hit = queryClient
        .getQueriesData<SearchView>({ queryKey: [ONLINE_SEARCH_KEY, selectedFileId, 'text'] })
        .flatMap(([, view]) => view?.hits ?? [])
        .find((h) => h.key === key);
      return hit && { fileId: selectedFileId!, hit, sources: [] };
    },
  });
}

export interface OfferPreview extends PreviewResult {
  /** The request itself failed; a feed that answered without prices has `data.errors`. */
  error: unknown;
}

/** Recent prices of several quote sources, loaded in parallel. */
export function useQuotePreviews(offerIds: readonly string[]): ReadonlyMap<string, OfferPreview> {
  const { selectedFileId } = usePortfolio();
  return useQueries({
    queries: offerIds.map((offer) => ({
      queryKey: [ONLINE_SEARCH_KEY, selectedFileId, 'preview', offer],
      queryFn: ({ signal }: { signal: AbortSignal }) => api.previewQuotes(selectedFileId!, offer, signal),
      enabled: Boolean(selectedFileId),
      staleTime: ONLINE_STALE_TIME,
      retry: false,
    })),
    combine: (results) =>
      new Map(results.map((r, i) => [offerIds[i], { isPending: r.isPending, data: r.data, error: r.error }])),
  });
}
