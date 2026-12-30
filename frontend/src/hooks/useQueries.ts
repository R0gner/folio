import {
  keepPreviousData,
  queryOptions,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { useCallback, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { ApiError, IS_DEMO_MODE, api, failWhenOffline, type ImportSettings } from '@/api/client';
import type {
  Benchmark,
  BenchmarksResponse,
  Change,
  CostMethod,
  FeedTestInput,
  CsvImportPreset,
  CsvMapping,
  Dashboard,
  FilesResponse,
  HoldingsResponse,
  ImportFileProgress,
  OverviewResponse,
  PortfolioFileSummary,
  TaxonomiesResponse,
  IsoDate,
  TaxonomyHistoryResponse,
  TradeSortField,
  TradeLots,
  TradeResultFilter,
  TradeStatusFilter,
  LockedPortfolioFile,
} from '@/api/types';
import { toDashboardInput } from '@/lib/dashboards';
import { isPermanentError } from '@/lib/errors';
import { localizeHoldings, localizeOverview, localizeTaxonomies, localizeTaxonomyHistory } from '@/lib/unassigned';
import { todayIsoDate } from '@/lib/dates';
import { useAuth } from './useAuth';
import { timeframeToDateRange, usePortfolio } from './usePortfolioContext';

/**
 * For a report valued up to `to`: live quotes when that is today. `LiveProvider` reloads these queries when a quote
 * changed, so the quotes need no place in the key.
 */
function livePrices(to?: string): { params: { prices?: 'live' }; meta?: { live: true } } {
  return to === undefined || to >= todayIsoDate() ? { params: { prices: 'live' }, meta: { live: true } } : { params: {} };
}

/** The one day of the day view; its prices are live whatever its date, since its close may not be in the file yet. */
export interface DayPeriod {
  from: IsoDate;
  to: IsoDate;
}

function reportPeriod(dateRange: { from?: IsoDate; to: IsoDate }, day: DayPeriod | undefined) {
  const { from, to } = day ?? dateRange;
  return { from, to, live: livePrices(day ? undefined : to), key: [from, to, ...(day ? ['day'] : [])] };
}

const LIST_STALE_TIME = 5 * 60_000;
const LIST_GC_TIME = 10 * 60_000;
const FILES_POLL_INTERVAL = 15_000;
const NO_LOCKED_FILES: readonly LockedPortfolioFile[] = [];
/** The first quotes of a new security arrive with a later revision, mostly within seconds: look for it this often. */
const QUOTES_DUE_POLL_INTERVAL = 2_000;
const QUOTES_DUE_FOR = 20_000;
let quotesDueUntil = 0;
/** First part of the keys of everything the online security search loads from other hosts. */
export const ONLINE_SEARCH_KEY = 'security-search';
/** Kept when a file changes: a save re-books a draft under a new UUID, so refetching the old one would only
 *  404; the online search would ask every source again and hold the save back. */
const KEPT_ON_CHANGE: readonly unknown[] = ['transaction-draft', ONLINE_SEARCH_KEY];

/**
 * The file list with each file's `revision`. Polled lightly and refetched on focus, so a file that
 * appears in the data folder opens and writes from elsewhere reach this tab (see `useRevisionSync`).
 */
export function useFilesQuery() {
  const { authenticated, isChecking } = useAuth();
  return useQuery({
    queryKey: ['files'],
    queryFn: () => api.getFiles(),
    enabled: authenticated && !isChecking,
    staleTime: 0,
    refetchOnWindowFocus: true,
    refetchInterval: IS_DEMO_MODE ? false : () => (Date.now() < quotesDueUntil ? QUOTES_DUE_POLL_INTERVAL : FILES_POLL_INTERVAL),
  });
}

/** Password protected files that are not open. Reads the list `useFilesQuery` keeps current, never asks itself. */
export function useLockedFiles(): readonly LockedPortfolioFile[] {
  return useQuery({ queryKey: ['files'], queryFn: () => api.getFiles(), enabled: false }).data?.locked ?? NO_LOCKED_FILES;
}

/**
 * Marks a file's cached read models stale once its revision moves, so writes from another tab, the
 * REST/MCP API or an external edit picked up by the file watcher show without a reload: active
 * queries refetch now, the rest on their next mount. Own writes trigger it too, which costs only
 * a cache hit on the backend (reports are cached per revision).
 */
export function useRevisionSync(files: PortfolioFileSummary[] | undefined) {
  const queryClient = useQueryClient();
  const seen = useRef<Map<string, number> | null>(null);
  useEffect(() => {
    if (!files) return;
    const previous = seen.current;
    // Keeps files that are gone, so one that comes back with other content is noticed.
    seen.current = new Map([...(previous ?? []), ...files.map((f) => [f.id, f.revision] as const)]);
    if (!previous) return;
    const changed = new Set(
      files.filter((f) => previous.has(f.id) && previous.get(f.id) !== f.revision).map((f) => f.id),
    );
    if (changed.size === 0) return;
    void queryClient.invalidateQueries({
      predicate: (q) => changed.has(q.queryKey[1] as string) && !KEPT_ON_CHANGE.includes(q.queryKey[0]),
    });
    void queryClient.invalidateQueries({ queryKey: [ONLINE_SEARCH_KEY], refetchType: 'none' });
  }, [files, queryClient]);
}

/** Brings what is on screen up to date with the file before a save; only what changed elsewhere loads again. */
export function useRefreshChanged() {
  const queryClient = useQueryClient();
  return useCallback(
    async (fileId: string | null | undefined) => {
      try {
        await queryClient.fetchQuery({ queryKey: ['files'], queryFn: () => api.getFiles(), staleTime: 0 });
      } catch {
        return; // The save itself reports what is wrong.
      }
      await rendered(); // `useRevisionSync` has marked what is out of date.
      await queryClient.refetchQueries(
        {
          type: 'active',
          predicate: (q) =>
            q.queryKey[1] === fileId && q.state.isInvalidated && !KEPT_ON_CHANGE.includes(q.queryKey[0]),
        },
        { cancelRefetch: false },
      );
      await rendered();
    },
    [queryClient],
  );
}

/** After query results reached the components (TanStack Query hands them over in a timer of its own). */
const rendered = () => new Promise<void>((resolve) => setTimeout(resolve));

export function useAccountsQuery() {
  const { selectedFileId, currency } = usePortfolio();
  const { authenticated } = useAuth();
  const live = livePrices();
  return useQuery({
    meta: live.meta,
    queryKey: ['accounts', selectedFileId, currency],
    queryFn: () => api.getAccounts(selectedFileId!, { currency, ...live.params }),
    enabled: Boolean(selectedFileId) && authenticated,
    staleTime: 60_000,
    placeholderData: keepPreviousData,
  });
}

/** PP's grouped accounts of the file: named combinations of depots and accounts with an ownership share. */
export function useClientFiltersQuery() {
  const { selectedFileId } = usePortfolio();
  const { authenticated } = useAuth();
  return useQuery({
    queryKey: ['client-filters', selectedFileId],
    queryFn: () => api.getClientFilters(selectedFileId!),
    enabled: Boolean(selectedFileId) && authenticated,
    staleTime: 60_000,
  });
}

/** Paged statement of one cash account or depot; independent of the global depot filter. */
export function useInfiniteLedgerQuery(uuid: string | undefined, pageSize = 50) {
  const { selectedFileId, currency } = usePortfolio();
  const { authenticated } = useAuth();
  return useInfiniteQuery({
    queryKey: ['ledger', selectedFileId, uuid, currency, pageSize],
    initialPageParam: 0,
    queryFn: ({ pageParam }) =>
      api.getLedger(selectedFileId!, uuid!, { currency, limit: pageSize, offset: pageParam }),
    getNextPageParam: (lastPage) => {
      const nextOffset = lastPage.offset + lastPage.entries.length;
      return nextOffset < lastPage.totalCount ? nextOffset : undefined;
    },
    enabled: Boolean(selectedFileId && uuid) && authenticated,
    staleTime: 60_000,
  });
}

/** `enabled`: false for a caller that shows another report right now. */
export function useOverviewQuery(day?: DayPeriod, enabled = true) {
  const { selectedFileId, filter, currency, dateRange } = usePortfolio();
  const { authenticated } = useAuth();
  const { t } = useTranslation();
  const select = useCallback((data: OverviewResponse) => localizeOverview(data, t), [t]);
  const { from, to, live, key } = reportPeriod(dateRange, day);
  return useQuery({
    meta: live.meta,
    select,
    queryKey: ['overview', selectedFileId, filter, currency, ...key],
    queryFn: () =>
      api.getOverview(selectedFileId!, {
        filter,
        from,
        to,
        currency,
        ...live.params,
      }),
    enabled: enabled && Boolean(selectedFileId) && authenticated,
    staleTime: 60_000,
    placeholderData: keepPreviousData,
  });
}

export function usePerformanceQuery(benchmarks: readonly string[] = [], enabled = true) {
  const { selectedFileId, filter, currency, dateRange } = usePortfolio();
  const { authenticated } = useAuth();
  const live = livePrices(dateRange.to);
  return useQuery({
    meta: live.meta,
    queryKey: ['performance', selectedFileId, filter, currency, dateRange.from, dateRange.to, benchmarks],
    queryFn: () =>
      api.getPerformance(selectedFileId!, {
        filter,
        from: dateRange.from,
        to: dateRange.to,
        currency,
        benchmarks,
        ...live.params,
      }),
    enabled: enabled && Boolean(selectedFileId) && authenticated,
    staleTime: 60_000,
    placeholderData: keepPreviousData,
  });
}

/** Daily balance (cash account, in its own currency) or value + invested capital (depot) over the active period. */
export function useAccountPerformanceQuery(uuid: string | undefined, currencyOverride?: string) {
  const { selectedFileId, currency, dateRange } = usePortfolio();
  const { authenticated } = useAuth();
  const targetCurrency = currencyOverride ?? currency;
  const live = livePrices(dateRange.to);
  return useQuery({
    meta: live.meta,
    queryKey: ['account-performance', selectedFileId, uuid, targetCurrency, dateRange.from, dateRange.to],
    queryFn: () =>
      api.getPerformance(selectedFileId!, {
        filter: uuid,
        from: dateRange.from,
        to: dateRange.to,
        currency: targetCurrency,
        ...live.params,
      }),
    enabled: !IS_DEMO_MODE && Boolean(selectedFileId && uuid) && authenticated,
    staleTime: 60_000,
    placeholderData: keepPreviousData,
  });
}

/** What the performance chart is compared with; the demo has no comparison. */
export function useBenchmarksQuery() {
  const { selectedFileId } = usePortfolio();
  const { authenticated } = useAuth();
  return useQuery({
    queryKey: ['benchmarks', selectedFileId],
    queryFn: () => api.getBenchmarks(selectedFileId!),
    enabled: !IS_DEMO_MODE && Boolean(selectedFileId) && authenticated,
    staleTime: 60_000,
  });
}

/** Shows the new choice at once. In read-only mode it is not stored and lasts until the next reload. */
export function useBenchmarksMutation() {
  const { selectedFileId } = usePortfolio();
  const queryClient = useQueryClient();
  const canWrite = useCanWrite();
  const queryKey = ['benchmarks', selectedFileId];
  return useMutation({
    mutationFn: async (benchmarks: Benchmark[]) =>
      canWrite && selectedFileId ? api.saveBenchmarks(selectedFileId, benchmarks.map((b) => b.id)) : null,
    // One after the other, so that the last tap is also the last write.
    scope: { id: `benchmarks:${selectedFileId}` },
    onMutate: async (benchmarks) => {
      await queryClient.cancelQueries({ queryKey });
      queryClient.setQueryData<BenchmarksResponse>(queryKey, { fileId: selectedFileId ?? '', benchmarks });
    },
    onError: () => queryClient.invalidateQueries({ queryKey }),
  });
}

/** How the initial value of the selected period became the final value. */
export function usePerformanceCalculationQuery() {
  const { selectedFileId, filter, currency, dateRange } = usePortfolio();
  const { authenticated } = useAuth();
  const live = livePrices(dateRange.to);
  return useQuery({
    meta: live.meta,
    queryKey: ['performance-calculation', selectedFileId, filter, currency, dateRange.from, dateRange.to],
    queryFn: () =>
      api.getPerformanceCalculation(selectedFileId!, { filter, from: dateRange.from, to: dateRange.to, currency, ...live.params }),
    enabled: Boolean(selectedFileId) && authenticated,
    staleTime: 60_000,
    placeholderData: keepPreviousData,
  });
}

/** Returns per month and year of the selected period. */
export function useMonthlyReturnsQuery() {
  const { selectedFileId, filter, currency, dateRange } = usePortfolio();
  const { authenticated } = useAuth();
  const live = livePrices(dateRange.to);
  return useQuery({
    meta: live.meta,
    queryKey: ['performance-monthly', selectedFileId, filter, currency, dateRange.from, dateRange.to],
    queryFn: () => api.getMonthlyReturns(selectedFileId!, { filter, from: dateRange.from, to: dateRange.to, currency, ...live.params }),
    enabled: Boolean(selectedFileId) && authenticated,
    staleTime: 60_000,
    placeholderData: keepPreviousData,
  });
}

/** Drawdown per day and the risk figures of the selected period. */
export function useRiskQuery(enabled = true) {
  const { selectedFileId, filter, currency, dateRange } = usePortfolio();
  const { authenticated } = useAuth();
  const live = livePrices(dateRange.to);
  return useQuery({
    meta: live.meta,
    queryKey: ['performance-risk', selectedFileId, filter, currency, dateRange.from, dateRange.to],
    queryFn: () => api.getRisk(selectedFileId!, { filter, from: dateRange.from, to: dateRange.to, currency, ...live.params }),
    enabled: enabled && Boolean(selectedFileId) && authenticated,
    staleTime: 60_000,
    placeholderData: keepPreviousData,
  });
}

/** Value, invested capital, gain and running totals per day of the selected period. */
export function useWealthQuery() {
  const { selectedFileId, filter, currency, dateRange } = usePortfolio();
  const { authenticated } = useAuth();
  const live = livePrices(dateRange.to);
  return useQuery({
    meta: live.meta,
    queryKey: ['performance-wealth', selectedFileId, filter, currency, dateRange.from, dateRange.to],
    queryFn: () => api.getWealth(selectedFileId!, { filter, from: dateRange.from, to: dateRange.to, currency, ...live.params }),
    enabled: Boolean(selectedFileId) && authenticated,
    staleTime: 60_000,
    placeholderData: keepPreviousData,
  });
}

/** Gain and return of every security in the selected period, best first. */
export function useContributorsQuery(day?: DayPeriod, enabled = true) {
  const { selectedFileId, filter, currency, dateRange } = usePortfolio();
  const { authenticated } = useAuth();
  const { from, to, live, key } = reportPeriod(dateRange, day);
  return useQuery({
    meta: live.meta,
    queryKey: ['performance-contributors', selectedFileId, filter, currency, ...key],
    queryFn: () => api.getContributors(selectedFileId!, { filter, from, to, currency, ...live.params }),
    enabled: enabled && Boolean(selectedFileId) && authenticated,
    staleTime: 60_000,
    placeholderData: keepPreviousData,
  });
}

/** Performance, gains, costs and dividend metrics per security in the selected period. */
export function useSecurityPerformanceQuery(costMethod: CostMethod = 'fifo') {
  const { selectedFileId, filter, currency, dateRange } = usePortfolio();
  const { authenticated } = useAuth();
  const live = livePrices(dateRange.to);
  return useQuery({
    meta: live.meta,
    queryKey: ['performance-securities', selectedFileId, filter, currency, dateRange.from, dateRange.to, costMethod],
    queryFn: () =>
      api.getSecurityPerformance(selectedFileId!, {
        filter,
        from: dateRange.from,
        to: dateRange.to,
        currency,
        costMethod,
        ...live.params,
      }),
    enabled: Boolean(selectedFileId) && authenticated,
    staleTime: 60_000,
    placeholderData: keepPreviousData,
  });
}

interface HoldingsQueryOptions {
  includeZero?: boolean;
  /** Value the holdings as of that day (default today). */
  to?: string;
  /** Classification to group by; `undefined` for none. */
  groupBy?: string;
  /** False while it is still open what to ask for. */
  ready?: boolean;
}

export function useHoldingsQuery({ includeZero = false, to, groupBy, ready = true }: HoldingsQueryOptions = {}) {
  const { selectedFileId, filter, currency } = usePortfolio();
  const { authenticated } = useAuth();
  const { t } = useTranslation();
  const select = useCallback((data: HoldingsResponse) => localizeHoldings(data, t), [t]);
  const live = livePrices(to);
  return useQuery({
    meta: live.meta,
    select,
    queryKey: ['holdings', selectedFileId, filter, currency, includeZero, to, groupBy],
    queryFn: () =>
      api.getHoldings(selectedFileId!, {
        filter,
        to,
        currency,
        includeZero,
        groupBy,
        ...live.params,
      }),
    enabled: Boolean(selectedFileId) && authenticated && ready,
    staleTime: LIST_STALE_TIME,
    gcTime: LIST_GC_TIME,
    placeholderData: keepPreviousData,
  });
}

function useInstrumentDetailOptions(range?: { from?: IsoDate; to: IsoDate }) {
  const { selectedFileId, filter, currency, dateRange: period } = usePortfolio();
  const dateRange = range ?? period;
  const { authenticated } = useAuth();
  const live = livePrices(dateRange.to);
  return (uuid: string | undefined) =>
    queryOptions({
      queryKey: ['instrument', selectedFileId, uuid, filter, currency, dateRange.from, dateRange.to],
      queryFn: () =>
        api.getInstrumentDetail(selectedFileId!, uuid!, {
          filter,
          from: dateRange.from,
          to: dateRange.to,
          currency,
          ...live.params,
        }),
      meta: live.meta,
      enabled: Boolean(selectedFileId && uuid) && authenticated,
      staleTime: 60_000,
    });
}

export function useInstrumentDetailQuery(uuid: string | undefined) {
  const options = useInstrumentDetailOptions();
  return useQuery({ ...options(uuid), placeholderData: keepPreviousData });
}

/** The security over the whole time, to tell a period without data from no data at all. */
export function useInstrumentAtMaxQuery(uuid: string | undefined, enabled = true) {
  const options = useInstrumentDetailOptions(timeframeToDateRange('MAX'))(uuid);
  return useQuery({ ...options, enabled: enabled && options.enabled });
}

/** A security as the file has it, without live quotes: what a mask edits. */
export function useStoredInstrumentQuery(uuid: string) {
  const { selectedFileId } = usePortfolio();
  const { authenticated } = useAuth();
  // Everything stored, whatever period the charts show, also a price dated in the future by mistake.
  const last = useInstrumentsQuery().data?.instruments.find((i) => i.uuid === uuid)?.latestPriceDate;
  const to = last && last > todayIsoDate() ? last : undefined;
  return useQuery({
    queryKey: ['instrument-stored', selectedFileId, uuid, to],
    queryFn: () => api.getInstrumentDetail(selectedFileId!, uuid, { from: '1900-01-01', to }),
    enabled: Boolean(selectedFileId) && authenticated,
    staleTime: 60_000,
    placeholderData: keepPreviousData,
  });
}

/**
 * Starts loading a security page when a row is pressed (touch) or hovered (mouse), so the request
 * runs during the ~100 ms before the click lands instead of after it. Cached for the page's staleTime.
 */
export function usePrefetchSecurity(): (uuid: string) => void {
  const queryClient = useQueryClient();
  const options = useInstrumentDetailOptions();
  return (uuid) => {
    const opts = options(uuid);
    if (opts.enabled) void queryClient.prefetchQuery(opts);
  };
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

export function useCostsQuery(
  kind: 'fees' | 'taxes',
  overrideRange?: { from?: string; to?: string },
  enabled = true,
) {
  const { selectedFileId, filter, currency } = usePortfolio();
  const { authenticated } = useAuth();
  const from = overrideRange?.from;
  const to = overrideRange?.to;
  return useQuery({
    queryKey: [kind, selectedFileId, filter, currency, from, to],
    queryFn: () => {
      const params = { filter, from, to, currency };
      return kind === 'fees' ? api.getFees(selectedFileId!, params) : api.getTaxes(selectedFileId!, params);
    },
    enabled: enabled && Boolean(selectedFileId) && authenticated,
    staleTime: 60_000,
    placeholderData: keepPreviousData,
  });
}

/** `to`: value the categories as of that day (default today). */
export function useTaxonomiesQuery(to?: string) {
  const { selectedFileId, filter, currency } = usePortfolio();
  const { authenticated } = useAuth();
  const { t } = useTranslation();
  const select = useCallback((data: TaxonomiesResponse) => localizeTaxonomies(data, t), [t]);
  const live = livePrices(to);
  return useQuery({
    meta: live.meta,
    queryKey: ['taxonomies', selectedFileId, filter, currency, to],
    queryFn: () =>
      api.getTaxonomies(selectedFileId!, {
        filter,
        to,
        currency,
        ...live.params,
      }),
    select,
    enabled: Boolean(selectedFileId) && authenticated,
    staleTime: 60_000,
    placeholderData: keepPreviousData,
  });
}

/** Taxonomy trees of the whole file (the global category filter lists them independent of the filter). */
export function useTaxonomyTreeQuery() {
  const { selectedFileId, currency } = usePortfolio();
  const { authenticated } = useAuth();
  const live = livePrices();
  return useQuery({
    meta: live.meta,
    queryKey: ['taxonomies', selectedFileId, 'all', currency],
    queryFn: () => api.getTaxonomies(selectedFileId!, { filter: 'all', currency, ...live.params }),
    enabled: Boolean(selectedFileId) && authenticated,
    staleTime: 60_000,
  });
}

export function useTaxonomyHistoryQuery(taxonomyId: string | null | undefined) {
  const { selectedFileId, filter, currency, dateRange } = usePortfolio();
  const { authenticated } = useAuth();
  const { t } = useTranslation();
  const select = useCallback((data: TaxonomyHistoryResponse) => localizeTaxonomyHistory(data, t), [t]);
  const live = livePrices(dateRange.to);
  return useQuery({
    meta: live.meta,
    select,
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
        ...live.params,
      }),
    enabled: Boolean(selectedFileId && taxonomyId) && authenticated,
    staleTime: 60_000,
    placeholderData: keepPreviousData,
  });
}

/**
 * Target against actual weights of one taxonomy as of today, and what to buy or sell to get there.
 * `amountToInvest`: spread over the positions on top; negative to withdraw. `includeNotHeld`: also give amounts
 * to what is not held, as PP does. The categories depend on neither.
 */
export function useRebalancingQuery(taxonomyId: string | null | undefined, amountToInvest = 0, includeNotHeld = false) {
  const { selectedFileId, filter, currency } = usePortfolio();
  const { authenticated } = useAuth();
  const live = livePrices();
  return useQuery({
    meta: live.meta,
    queryKey: ['rebalancing', selectedFileId, taxonomyId, filter, currency, amountToInvest, includeNotHeld],
    queryFn: () => api.getRebalancing(selectedFileId!, taxonomyId!, { filter, currency, amountToInvest, includeNotHeld, ...live.params }),
    enabled: Boolean(selectedFileId && taxonomyId) && authenticated,
    staleTime: 60_000,
    placeholderData: keepPreviousData,
  });
}

export function useInfiniteTransactionsQuery(params: {
  type?: string;
  search?: string;
  securityUuid?: string;
  /** Name of a savings plan: everything it booked, whatever the filter. */
  plan?: string;
  sortBy?: string;
  sortDir?: 'asc' | 'desc';
  pageSize?: number;
}) {
  const { selectedFileId, filter: chosen, currency } = usePortfolio();
  const filter = params.plan === undefined ? chosen : 'all';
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
      params.plan,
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
        plan: params.plan,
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

/** Transactions under the global filter alone (no type or search): the "of N" of a filtered list. */
export function useTransactionsTotalQuery(enabled: boolean) {
  const { selectedFileId, filter, currency } = usePortfolio();
  const { authenticated } = useAuth();
  return useQuery({
    queryKey: ['transactions', selectedFileId, filter, currency, 'total'],
    queryFn: () => api.getTransactions(selectedFileId!, { filter, currency, limit: 1, offset: 0 }),
    select: (page) => page.totalCount,
    enabled: enabled && Boolean(selectedFileId) && authenticated,
    staleTime: LIST_STALE_TIME,
    gcTime: LIST_GC_TIME,
  });
}

export function useTradesQuery(params: {
  status?: TradeStatusFilter;
  result?: TradeResultFilter;
  search?: string;
  security?: string;
  lots?: TradeLots;
  groupBy?: string;
  sortBy?: TradeSortField;
  sortDir?: 'asc' | 'desc';
}, enabled = true) {
  const { selectedFileId, filter, currency } = usePortfolio();
  const { authenticated } = useAuth();
  const live = livePrices();
  return useQuery({
    meta: live.meta,
    queryKey: ['trades', selectedFileId, filter, currency, params],
    queryFn: () => api.getTrades(selectedFileId!, { filter, currency, ...params, ...live.params }),
    enabled: enabled && Boolean(selectedFileId) && authenticated,
    staleTime: LIST_STALE_TIME,
    gcTime: LIST_GC_TIME,
    // The list stays while a filter, search or sort loads; a security's page never shows another one's trades.
    placeholderData: params.security ? undefined : keepPreviousData,
  });
}

export function useRefreshQuotesMutation() {
  const { selectedFileId } = usePortfolio();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => {
      if (!selectedFileId) throw new Error('No file selected');
      return failWhenOffline((signal) => api.refreshQuotes(selectedFileId, signal));
    },
    // Offline the request has to fail at once; by default it would wait, busy, for the network to return.
    networkMode: 'always',
    onSuccess: async () => {
      await queryClient.invalidateQueries();
    },
  });
}

export function useHealthQuery() {
  return useQuery({
    queryKey: ['health'],
    queryFn: () => api.getHealth(),
    staleTime: 5 * 60_000,
  });
}

/** Whether this Folio accepts writes (not demo mode, not `FOLIO_READ_ONLY`); write controls show disabled otherwise. */
export function useCanWrite(): boolean {
  const { data } = useHealthQuery();
  return !IS_DEMO_MODE && Boolean(data) && !data?.readOnly;
}

/**
 * Why writes are off (demo / read-only), as the title of a disabled write control, so menus never look
 * empty; undefined while writes work (or health is still loading).
 */
export function useWriteLockReason(): string | undefined {
  const { t } = useTranslation();
  const { data } = useHealthQuery();
  if (IS_DEMO_MODE) return t('controls.writeLockedDemo');
  return data?.readOnly ? t('controls.writeLockedReadOnly') : undefined;
}

export function useBackupsQuery() {
  const { selectedFileId } = usePortfolio();
  return useFileBackupsQuery(selectedFileId ?? undefined);
}

/** Backups & sidecar counts for any portfolio file (used on `/data/files/:id` without polling overhead). */
export function useFileBackupsQuery(fileId: string | undefined) {
  const { authenticated } = useAuth();
  return useQuery({
    queryKey: ['backups', fileId],
    queryFn: () => api.getBackups(fileId!),
    enabled: Boolean(fileId) && authenticated,
    staleTime: 0,
    refetchOnWindowFocus: true,
  });
}

/** Deletes a portfolio file, purges its cached queries, switches active file if needed, and refreshes files/notices. */
export function useDeletePortfolioFileMutation() {
  const { files, handleFileDeleted } = usePortfolio();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (params: { fileId: string; deleteBackups: boolean; expectedRevision?: number }) =>
      api.deleteFile(params.fileId, {
        deleteBackups: params.deleteBackups,
        expectedRevision: params.expectedRevision,
      }),
    onSuccess: async (res, vars) => {
      const remaining = files.filter((f) => f.id !== vars.fileId);
      const nextActive = handleFileDeleted(vars.fileId, remaining);
      queryClient.removeQueries({ predicate: (q) => q.queryKey[1] === vars.fileId });
      queryClient.setQueryData<FilesResponse>(['files'], (old) => ({ files: remaining, locked: (old?.locked ?? []).filter((f) => f.id !== vars.fileId) }));
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['files'] }),
        queryClient.invalidateQueries({ queryKey: ['notices'] }),
      ]);
      return { response: res, remaining, nextActive };
    },
  });
}

export interface NewPortfolioInput {
  name: string;
  baseCurrency: string;
  /** Optional first cash account and depot (booked against that account); empty skips it. */
  accountName: string;
  depotName: string;
}

/** First portfolio file, either imported from Portfolio Performance or created empty; then opens it. */
export function useAddPortfolioFileMutation() {
  const { setSelectedFileId } = usePortfolio();
  const queryClient = useQueryClient();
  return useMutation({
    gcTime: 0, // the variables may hold a password
    mutationFn: async (source: { file: File; password?: string } | NewPortfolioInput): Promise<PortfolioFileSummary> => {
      if ('file' in source) return api.importFile(source.file, source.password);
      const accountName = source.accountName.trim() || undefined;
      const depotName = source.depotName.trim() || undefined;
      return api.createFile(source.name.trim(), source.baseCurrency, { accountName, depotName });
    },
    onSuccess: async (file) => {
      setSelectedFileId(file.id);
      await queryClient.invalidateQueries({ queryKey: ['files'] });
    },
  });
}

/** Opens a password protected file and switches to it; `onOpened` also runs when the form is gone by then. */
export function useUnlockFileMutation(onOpened?: () => void) {
  const { setSelectedFileId } = usePortfolio();
  const queryClient = useQueryClient();
  return useMutation({
    gcTime: 0, // the variables hold the password
    mutationFn: ({ fileId, password }: { fileId: string; password: string }) => api.unlockFile(fileId, password),
    onSuccess: async (file) => {
      onOpened?.();
      setSelectedFileId(file.id);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['files'] }),
        queryClient.invalidateQueries({ queryKey: ['notices'] }),
      ]);
    },
  });
}

/** Price figures of every security for the columns of a list; loads only while one is shown. */
export function useSecurityPricesQuery({ to, enabled }: { to?: string; enabled: boolean }) {
  const { selectedFileId } = usePortfolio();
  const { authenticated } = useAuth();
  const live = livePrices(to);
  return useQuery({
    meta: live.meta,
    queryKey: ['security-prices', selectedFileId, to],
    queryFn: () => api.getSecurityPrices(selectedFileId!, { to, ...live.params }),
    enabled: enabled && !IS_DEMO_MODE && Boolean(selectedFileId) && authenticated,
    staleTime: LIST_STALE_TIME,
    placeholderData: keepPreviousData,
  });
}

export function useWatchlistsQuery() {
  const { selectedFileId } = usePortfolio();
  const { authenticated } = useAuth();
  const live = livePrices();
  return useQuery({
    meta: live.meta,
    queryKey: ['watchlists', selectedFileId],
    queryFn: () => api.getWatchlists(selectedFileId!, live.params),
    enabled: Boolean(selectedFileId) && authenticated,
    staleTime: 30_000,
  });
}

/** The user's own dashboards of the file (navigation, dashboard pages); another device may have changed them. */
export function useDashboardsQuery() {
  const { selectedFileId } = usePortfolio();
  const { authenticated } = useAuth();
  return useQuery({
    queryKey: ['dashboards', selectedFileId],
    queryFn: () => api.getDashboards(selectedFileId!),
    enabled: Boolean(selectedFileId) && authenticated,
    staleTime: 60_000,
    refetchOnWindowFocus: true,
  });
}

/** Saves all dashboards of the file at once; `version` is the one the edit started from (409 when it moved on). */
export function useSaveDashboardsMutation() {
  const { selectedFileId } = usePortfolio();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ dashboards, version }: { dashboards: (Omit<Dashboard, 'id'> & { id?: string })[]; version: string }) => {
      if (!selectedFileId) throw new Error('No file selected');
      return api.saveDashboards(selectedFileId, dashboards.map(toDashboardInput), version);
    },
    onSuccess: async (saved) => {
      // A read still under way would put the old list back.
      await queryClient.cancelQueries({ queryKey: ['dashboards', saved.fileId] });
      queryClient.setQueryData(['dashboards', saved.fileId], saved);
    },
  });
}

/** Security master data of the file (watchlist picker); loads only when `enabled`. */
export function useInstrumentsQuery(enabled = true) {
  const { selectedFileId } = usePortfolio();
  const { authenticated } = useAuth();
  return useQuery({
    queryKey: ['instruments', selectedFileId],
    queryFn: () => api.getInstruments(selectedFileId!),
    enabled: enabled && Boolean(selectedFileId) && authenticated,
    staleTime: 5 * 60_000,
  });
}

/**
 * One atomic changeset through the operation core; refreshes the given read models plus the
 * backup list and audit log every write touches.
 */
function useChangesMutation(queryKey: string) {
  const { selectedFileId } = usePortfolio();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (changes: Change[]) => {
      if (!selectedFileId) throw new Error('No file selected');
      return api.applyChanges(selectedFileId, changes);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: [queryKey] });
      await queryClient.invalidateQueries({ queryKey: ['backups'] });
      await queryClient.invalidateQueries({ queryKey: ['audit'] });
    },
    // A rejected write usually means the list changed elsewhere (e.g. deleted in another tab).
    onError: () => queryClient.invalidateQueries({ queryKey: [queryKey] }),
  });
}

/**
 * Save of a data maintenance mask: one atomic changeset. A booking or account change can move every figure
 * (holdings, performance, balances), so all read models refresh.
 */
/** Writes a changeset to the selected file, or to `fileId` (the files mask edits any file). */
export function useDataChangesMutation(fileId?: string) {
  const { selectedFileId } = usePortfolio();
  const queryClient = useQueryClient();
  const target = fileId ?? selectedFileId;
  return useMutation({
    mutationFn: (changes: Change[]) => {
      if (!target) throw new Error('No file selected');
      return api.applyChanges(target, changes);
    },
    onSuccess: ({ results }) => {
      if (results.some((r) => (r.result as { quotesPending?: boolean } | null)?.quotesPending)) {
        quotesDueUntil = Date.now() + QUOTES_DUE_FOR;
      }
      void queryClient.invalidateQueries({ queryKey: [ONLINE_SEARCH_KEY], refetchType: 'none' });
      return queryClient.invalidateQueries({ predicate: (q) => !KEPT_ON_CHANGE.includes(q.queryKey[0]) });
    },
    onError: (error) => {
      // It was deleted elsewhere: lists load anew when they open, the mask on screen keeps what was typed.
      if (!(error instanceof ApiError) || error.status !== 404) return;
      void queryClient.invalidateQueries({ predicate: (q) => !KEPT_ON_CHANGE.includes(q.queryKey[0]), refetchType: 'none' });
    },
  });
}

/** What the changes would do, without writing them; no changes = no request. */
export function useChangesPreviewQuery(changes: Change[]) {
  const { selectedFileId } = usePortfolio();
  const writeLock = useWriteLockReason();
  return useQuery({
    queryKey: ['changes-preview', selectedFileId, changes],
    queryFn: ({ signal }) => api.previewChanges(selectedFileId!, changes, signal),
    enabled: Boolean(selectedFileId) && changes.length > 0 && !writeLock,
    placeholderData: keepPreviousData,
    // What it is compared with may have changed since, and an answer can be large.
    staleTime: 0,
    gcTime: 0,
    retry: (count, error) => !isPermanentError(error) && count < 2,
  });
}

/** One booking as edit draft; `live` false stops refetching (after a save re-booked it under a new UUID). */
export function useTransactionDraftQuery(uuid: string | undefined, live = true) {
  const { selectedFileId } = usePortfolio();
  const { authenticated } = useAuth();
  return useQuery({
    queryKey: ['transaction-draft', selectedFileId, uuid],
    queryFn: () => api.getTransactionDraft(selectedFileId!, uuid!),
    enabled: live && Boolean(selectedFileId && uuid) && authenticated,
    retry: (count, error) => !isPermanentError(error) && count < 2,
  });
}

/** Savings plans with amounts per month; `filter` replaces the one chosen in the app. */
export function usePlansOverviewQuery(filterOverride?: string) {
  const { selectedFileId, filter: chosen, currency } = usePortfolio();
  const { authenticated } = useAuth();
  const filter = filterOverride ?? chosen;
  return useQuery({
    queryKey: ['plans-overview', selectedFileId, filter, currency],
    queryFn: () => api.getPlansOverview(selectedFileId!, { filter, currency }),
    enabled: Boolean(selectedFileId) && authenticated,
    placeholderData: keepPreviousData,
  });
}

export function useAttributesQuery() {
  const { selectedFileId } = usePortfolio();
  const { authenticated } = useAuth();
  return useQuery({
    queryKey: ['attributes', selectedFileId],
    queryFn: () => api.getAttributes(selectedFileId!),
    enabled: Boolean(selectedFileId) && authenticated,
    staleTime: 60_000,
  });
}

export function usePlansQuery() {
  const { selectedFileId } = usePortfolio();
  const { authenticated } = useAuth();
  return useQuery({
    queryKey: ['plans', selectedFileId],
    queryFn: () => api.getPlans(selectedFileId!),
    enabled: Boolean(selectedFileId) && authenticated,
  });
}

export function useTaxonomyStructureQuery() {
  const { selectedFileId } = usePortfolio();
  const { authenticated } = useAuth();
  return useQuery({
    queryKey: ['taxonomy-structure', selectedFileId],
    queryFn: () => api.getTaxonomyStructure(selectedFileId!),
    enabled: Boolean(selectedFileId) && authenticated,
  });
}

export function useQuoteFeedsQuery() {
  const { authenticated } = useAuth();
  return useQuery({
    queryKey: ['quote-feeds'],
    queryFn: () => api.getQuoteFeeds(),
    enabled: authenticated,
    staleTime: Infinity,
  });
}

/** Tries feed settings without saving them (a download for a throwaway copy of the security). */
export function useTestQuoteFeedMutation() {
  const { selectedFileId } = usePortfolio();
  return useMutation({
    mutationFn: (input: FeedTestInput) => {
      if (!selectedFileId) throw new Error('No file selected');
      return api.testQuoteFeed(selectedFileId, input);
    },
  });
}

/**
 * Sends a changeset while the page goes away (reload, tab closed): a keepalive request the browser
 * finishes after unload. For writes that were deferred (undo window) and must not be lost.
 */
export function useSendChangesOnUnload(): (changes: Change[]) => void {
  const { selectedFileId } = usePortfolio();
  return useCallback(
    (changes: Change[]) => {
      if (selectedFileId) void api.applyChanges(selectedFileId, changes, { keepalive: true }).catch(() => undefined);
    },
    [selectedFileId],
  );
}

/** Watchlist changes (`watchlist.create|update|delete`). */
export function useWatchlistMutation() {
  return useChangesMutation('watchlists');
}

/** Custom reporting period changes (`reportingPeriod.add|remove`), stored in the file like PP desktop. */
export function useReportingPeriodMutation() {
  return useChangesMutation('reporting-periods');
}

export function useRestoreBackupMutation() {
  const { selectedFileId } = usePortfolio();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (backupId: string) => {
      if (!selectedFileId) throw new Error('No file selected');
      return api.restoreBackup(selectedFileId, backupId);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries();
    },
  });
}

/**
 * The activity log, newest first, loaded page by page. The Log lists also show writes from agents and
 * other tabs, so they refresh whenever the window regains focus.
 */
export function useInfiniteAuditLogQuery(pageSize = 50) {
  const { selectedFileId } = usePortfolio();
  const { authenticated } = useAuth();
  return useInfiniteQuery({
    queryKey: ['audit', selectedFileId, pageSize],
    initialPageParam: 0,
    queryFn: ({ pageParam }) => api.getAuditLog(selectedFileId!, { limit: pageSize, offset: pageParam }),
    getNextPageParam: (lastPage) => {
      const nextOffset = lastPage.offset + lastPage.entries.length;
      return nextOffset < lastPage.totalCount ? nextOffset : undefined;
    },
    enabled: Boolean(selectedFileId) && authenticated,
    staleTime: 0,
    refetchOnWindowFocus: true,
  });
}

export function useAccountingRulesQuery() {
  const { selectedFileId, language } = usePortfolio();
  const { authenticated } = useAuth();
  return useQuery({
    queryKey: ['accounting-rules', selectedFileId, language],
    queryFn: () => api.getAccountingRules(selectedFileId!, language),
    enabled: Boolean(selectedFileId) && authenticated,
    staleTime: 5 * 60_000,
  });
}

export function useSaveAccountingRulesMutation() {
  const { selectedFileId } = usePortfolio();
  const queryClient = useQueryClient();
  return useMutation({
    /** `expectedVersion`: the rules version the draft started from (409 rules-changed if it moved on). */
    mutationFn: (params: { content: string; scope?: 'file' | 'global'; expectedVersion?: string }) => {
      if (!selectedFileId) throw new Error('No file selected');
      return api.saveAccountingRules(selectedFileId, params.content, params.scope ?? 'file', params.expectedVersion);
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['accounting-rules', selectedFileId] }),
        queryClient.invalidateQueries({ queryKey: ['audit', selectedFileId] }),
      ]);
    },
  });
}

export function useImportMutation() {
  const { selectedFileId, language } = usePortfolio();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (params: {
      kind: 'pdf' | 'csv';
      files: File[];
      preset?: CsvImportPreset;
      mapping?: CsvMapping;
      dryRun: boolean;
      settings?: ImportSettings;
      items?: string[];
      onFile?: (progress: ImportFileProgress) => void;
    }) => {
      if (!selectedFileId) throw new Error('No file selected');
      if (params.kind === 'csv') {
        return api.importCsv(selectedFileId, {
          file: params.files[0],
          preset: params.preset,
          mapping: params.mapping,
          dryRun: params.dryRun,
          settings: params.settings,
          items: params.items,
          source: 'web-ui',
          language,
        });
      }
      return api.importPdf(selectedFileId, {
        files: params.files,
        dryRun: params.dryRun,
        settings: params.settings,
        items: params.items,
        source: 'web-ui',
        onFile: params.onFile,
      });
    },
    onSuccess: async (data) => {
      if (!data.dryRun) {
        await queryClient.invalidateQueries();
      }
    },
  });
}

/** The names of the saved CSV templates, the newest first. */
export function useCsvTemplatesQuery(enabled: boolean) {
  return useQuery({ queryKey: ['csv-templates'], queryFn: api.getCsvTemplates, enabled });
}

export function useSaveCsvTemplateMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ name, mapping }: { name: string; mapping: CsvMapping }) => api.saveCsvTemplate(name, mapping),
    onSuccess: (data) => queryClient.setQueryData(['csv-templates'], data),
  });
}

export function useDeleteCsvTemplateMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (name: string) => api.deleteCsvTemplate(name),
    onSuccess: (data) => queryClient.setQueryData(['csv-templates'], data),
  });
}

/** Open notices (problems that stay until fixed); polled so the sidebar badge stays current. */
/**
 * Alerts for the nav badge and the Alerts page. Loaded at app start and reloaded whenever a
 * portfolio file appears, changes or reloads (its key follows file ids + revisions), on focus and
 * every 2 minutes, so the badge is current without opening the page.
 */
export function useNoticesQuery() {
  const { authenticated } = useAuth();
  const files = useFilesQuery();
  const filesKey = files.data?.files.map((f) => `${f.id}:${f.revision}`).join(',') ?? '';
  return useQuery({
    queryKey: ['notices', filesKey],
    queryFn: () => api.getNotices(),
    enabled: authenticated,
    placeholderData: keepPreviousData,
    staleTime: 30_000,
    refetchInterval: 2 * 60_000,
  });
}

/** Source, last close and state of every security's closing prices. */
export function useQuoteStatusQuery() {
  const { selectedFileId } = usePortfolio();
  const { authenticated } = useAuth();
  const revision = useFilesQuery().data?.files.find((f) => f.id === selectedFileId)?.revision;
  return useQuery({
    queryKey: ['quote-status', selectedFileId, revision],
    queryFn: () => api.getQuoteStatus(selectedFileId!),
    enabled: Boolean(selectedFileId) && authenticated,
    placeholderData: (previous) => (previous?.fileId === selectedFileId ? previous : undefined),
    staleTime: 30_000,
  });
}

/** Marks an error (or all with `null`) as done; refreshes the alerts and the nav badge. */
export function useResolveErrorMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string | null) => api.resolveError(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['notices'] }),
  });
}

/**
 * Switches one security's historical quote feed (e.g. to MANUAL to stop fetching it, and back for
 * undo) through the write core; the warning drops the security right away.
 */
export function useSetQuoteFeedMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ fileId, uuid, feed }: { fileId: string; uuid: string; feed: string }) =>
      api.applyChanges(fileId, [{ op: 'instrument.update', input: { uuid, feed } }]),
    onSuccess: async () => {
      await queryClient.invalidateQueries();
    },
  });
}

export function useQuoteSourcesQuery() {
  const { authenticated } = useAuth();
  return useQuery({
    queryKey: ['quote-sources'],
    queryFn: () => api.getQuoteSources(),
    enabled: authenticated,
    staleTime: 30_000,
  });
}

/** Any change to quote source credentials; refreshes the status, the notices it drives and the online search. */
export function useQuoteSourceMutation<TArgs, TResult>(fn: (args: TArgs) => Promise<TResult>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['quote-sources'] });
      await queryClient.invalidateQueries({ queryKey: ['notices'] });
      await queryClient.invalidateQueries({ queryKey: [ONLINE_SEARCH_KEY] });
    },
  });
}
