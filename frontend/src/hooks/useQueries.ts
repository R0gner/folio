import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { api } from '@/api/client';
import type { TradeSortField, TradeStatusFilter } from '@/api/types';
import { useAuth } from './useAuth';
import { usePortfolio } from './usePortfolioContext';

const LIST_STALE_TIME = 5 * 60_000;
const LIST_GC_TIME = 10 * 60_000;

export function useFilesQuery() {
  const { authenticated, isChecking } = useAuth();
  return useQuery({
    queryKey: ['files'],
    queryFn: () => api.getFiles(),
    enabled: authenticated && !isChecking,
    staleTime: 60_000,
  });
}

export function useAccountsQuery() {
  const { selectedFileId, currency } = usePortfolio();
  const { authenticated } = useAuth();
  return useQuery({
    queryKey: ['accounts', selectedFileId, currency],
    queryFn: () => api.getAccounts(selectedFileId!, { currency }),
    enabled: Boolean(selectedFileId) && authenticated,
    staleTime: 60_000,
    placeholderData: keepPreviousData,
  });
}

export function useOverviewQuery() {
  const { selectedFileId, filter, currency, dateRange } = usePortfolio();
  const { authenticated } = useAuth();
  return useQuery({
    queryKey: ['overview', selectedFileId, filter, currency, dateRange.from, dateRange.to],
    queryFn: () =>
      api.getOverview(selectedFileId!, {
        filter,
        from: dateRange.from,
        to: dateRange.to,
        currency,
      }),
    enabled: Boolean(selectedFileId) && authenticated,
    staleTime: 60_000,
    placeholderData: keepPreviousData,
  });
}

export function usePerformanceQuery() {
  const { selectedFileId, filter, currency, dateRange } = usePortfolio();
  const { authenticated } = useAuth();
  return useQuery({
    queryKey: ['performance', selectedFileId, filter, currency, dateRange.from, dateRange.to],
    queryFn: () =>
      api.getPerformance(selectedFileId!, {
        filter,
        from: dateRange.from,
        to: dateRange.to,
        currency,
      }),
    enabled: Boolean(selectedFileId) && authenticated,
    staleTime: 60_000,
    placeholderData: keepPreviousData,
  });
}

export function useHoldingsQuery(includeZero = false) {
  const { selectedFileId, filter, currency } = usePortfolio();
  const { authenticated } = useAuth();
  return useQuery({
    queryKey: ['holdings', selectedFileId, filter, currency, includeZero],
    queryFn: () =>
      api.getHoldings(selectedFileId!, {
        filter,
        currency,
        includeZero,
      }),
    enabled: Boolean(selectedFileId) && authenticated,
    staleTime: LIST_STALE_TIME,
    gcTime: LIST_GC_TIME,
    placeholderData: keepPreviousData,
  });
}

export function useInstrumentDetailQuery(uuid: string | undefined) {
  const { selectedFileId, filter, currency, dateRange } = usePortfolio();
  const { authenticated } = useAuth();
  return useQuery({
    queryKey: ['instrument', selectedFileId, uuid, filter, currency, dateRange.from, dateRange.to],
    queryFn: () =>
      api.getInstrumentDetail(selectedFileId!, uuid!, {
        filter,
        from: dateRange.from,
        to: dateRange.to,
        currency,
      }),
    enabled: Boolean(selectedFileId && uuid) && authenticated,
    staleTime: 60_000,
    placeholderData: keepPreviousData,
  });
}

export function useDividendsQuery(overrideRange?: { from?: string; to?: string }) {
  const { selectedFileId, filter, currency } = usePortfolio();
  const { authenticated } = useAuth();
  const from = overrideRange?.from;
  const to = overrideRange?.to;
  return useQuery({
    queryKey: ['dividends', selectedFileId, filter, currency, from, to],
    queryFn: () =>
      api.getDividends(selectedFileId!, {
        filter,
        from,
        to,
        currency,
      }),
    enabled: Boolean(selectedFileId) && authenticated,
    staleTime: 60_000,
    placeholderData: keepPreviousData,
  });
}

export function useTaxonomiesQuery() {
  const { selectedFileId, filter, currency } = usePortfolio();
  const { authenticated } = useAuth();
  return useQuery({
    queryKey: ['taxonomies', selectedFileId, filter, currency],
    queryFn: () =>
      api.getTaxonomies(selectedFileId!, {
        filter,
        currency,
      }),
    enabled: Boolean(selectedFileId) && authenticated,
    staleTime: 60_000,
    placeholderData: keepPreviousData,
  });
}

export function useTaxonomyHistoryQuery(taxonomyId: string | null | undefined) {
  const { selectedFileId, filter, currency, dateRange } = usePortfolio();
  const { authenticated } = useAuth();
  return useQuery({
    queryKey: [
      'taxonomy-history',
      selectedFileId,
      taxonomyId,
      filter,
      currency,
      dateRange.from,
      dateRange.to,
    ],
    queryFn: () =>
      api.getTaxonomyHistory(selectedFileId!, taxonomyId!, {
        filter,
        from: dateRange.from,
        to: dateRange.to,
        currency,
      }),
    enabled: Boolean(selectedFileId && taxonomyId) && authenticated,
    staleTime: 60_000,
    placeholderData: keepPreviousData,
  });
}

export function useInfiniteTransactionsQuery(params: {
  type?: string;
  search?: string;
  securityUuid?: string;
  sortBy?: string;
  sortDir?: 'asc' | 'desc';
  pageSize?: number;
}) {
  const { selectedFileId, filter, currency } = usePortfolio();
  const { authenticated } = useAuth();
  const pageSize = params.pageSize ?? 50;

  return useInfiniteQuery({
    queryKey: [
      'transactions',
      selectedFileId,
      filter,
      currency,
      params.type,
      params.search,
      params.securityUuid,
      params.sortBy,
      params.sortDir,
      pageSize,
    ],
    initialPageParam: 0,
    queryFn: ({ pageParam }) =>
      api.getTransactions(selectedFileId!, {
        filter,
        currency,
        type: params.type,
        search: params.search,
        securityUuid: params.securityUuid,
        sortBy: params.sortBy,
        sortDir: params.sortDir,
        limit: pageSize,
        offset: pageParam,
      }),
    getNextPageParam: (lastPage) => {
      const nextOffset = lastPage.offset + lastPage.transactions.length;
      return nextOffset < lastPage.totalCount ? nextOffset : undefined;
    },
    enabled: Boolean(selectedFileId) && authenticated,
    staleTime: LIST_STALE_TIME,
    gcTime: LIST_GC_TIME,
    placeholderData: keepPreviousData,
  });
}

export function useTradesQuery(params: {
  status?: TradeStatusFilter;
  security?: string;
  sortBy?: TradeSortField;
  sortDir?: 'asc' | 'desc';
}) {
  const { selectedFileId, filter, currency } = usePortfolio();
  const { authenticated } = useAuth();
  return useQuery({
    queryKey: [
      'trades',
      selectedFileId,
      filter,
      currency,
      params.status ?? 'all',
      params.security ?? '',
      params.sortBy ?? 'entryDate',
      params.sortDir ?? 'desc',
    ],
    queryFn: () =>
      api.getTrades(selectedFileId!, {
        filter,
        currency,
        status: params.status,
        security: params.security,
        sortBy: params.sortBy,
        sortDir: params.sortDir,
      }),
    enabled: Boolean(selectedFileId) && authenticated,
    staleTime: LIST_STALE_TIME,
    gcTime: LIST_GC_TIME,
    placeholderData: keepPreviousData,
  });
}

export function useRefreshQuotesMutation() {
  const { selectedFileId } = usePortfolio();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => {
      if (!selectedFileId) throw new Error('No file selected');
      return api.refreshQuotes(selectedFileId);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries();
    },
  });
}
