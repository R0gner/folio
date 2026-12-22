import { createContext, useContext, useEffect, useMemo } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { IS_DEMO_MODE, api } from '@/api/client';
import type { IsoDate, LiveGap, LiveReport } from '@/api/types';
import { useAuth } from '@/hooks/useAuth';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { formatDate } from '@/lib/format';
import { quoteTime, type LiveScope } from '@/lib/liveQuotes';

const RETRY_AFTER_ERROR = 60_000;

export interface LiveContextValue {
  /** The last answer for the open file; its `filter` is that of the app, not of a dashboard tile. */
  report: LiveReport | null;
  /** Adds what one part of the page needs; the returned function takes it back. */
  addScope: (scope: LiveScope) => () => void;
}

export const LiveContext = createContext<LiveContextValue>({ report: null, addScope: () => () => undefined });

/** The live state for `filter`: refetched as the server says while the page is visible, never in the background. */
export function useLiveReport(filter: string, scope: LiveScope): LiveReport | null {
  const { selectedFileId, currency } = usePortfolio();
  const { authenticated } = useAuth();
  const { data } = useQuery({
    queryKey: ['live', selectedFileId, filter, currency, scope.securities, scope.focus],
    queryFn: () => api.getLive(selectedFileId!, { filter, currency, ...scope }),
    enabled: !IS_DEMO_MODE && Boolean(selectedFileId) && authenticated,
    staleTime: 0,
    refetchInterval: ({ state }) =>
      state.status === 'error' || !state.data ? RETRY_AFTER_ERROR : state.data.nextPollSeconds * 1000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
    placeholderData: keepPreviousData,
  });
  return data?.fileId === selectedFileId ? (data ?? null) : null;
}

function useLiveScope({ securities, focus }: LiveScope) {
  const { addScope } = useContext(LiveContext);
  useEffect(() => (securities || focus ? addScope({ securities, focus }) : undefined), [addScope, securities, focus]);
}

/** While mounted, quotes of these securities are loaded too. */
export function useLiveSecurities(uuids: readonly string[]) {
  useLiveScope({ securities: uuids.join(',') || undefined });
}

/** While mounted, the quote of this security is loaded every minute. */
export function useLiveFocus(uuid: string | undefined) {
  useLiveScope({ focus: uuid });
}

/** For the total value: time of its newest quote, if of today, and what counts with an older price instead. */
export function useLiveTotal(): { time?: string; gaps: readonly LiveGap[] } {
  const { report } = useContext(LiveContext);
  const { filter, currency, locale } = usePortfolio();
  return useMemo(() => {
    if (!report?.version || report.filter !== filter || report.currency !== currency) return { gaps: [] };
    return { time: quoteTime(report.quotedAt, locale), gaps: report.gaps };
  }, [report, filter, currency, locale]);
}

/** The live quote of one security of the file, or why it has none; while mounted it is loaded. */
export function useLiveSecurity(uuid: string): { quote?: { price: number; when: string }; gap?: LiveGap['reason'] } {
  const { report } = useContext(LiveContext);
  const { locale } = usePortfolio();
  useLiveScope({ securities: uuid });
  const quote = report?.quotes.find((q) => q.securityUuid === uuid);
  return {
    quote: quote && { price: quote.price, when: quoteTime(quote.quotedAt, locale) ?? formatDate(quote.date, locale) },
    gap: report?.gaps.find((g) => g.securityUuid === uuid)?.reason,
  };
}

/** Time of today's live quote behind the price of `date`; undefined when the price is a close or states no time. */
export function useQuoteTimes(): (uuid: string, date: IsoDate | null) => string | undefined {
  const { report } = useContext(LiveContext);
  const { locale } = usePortfolio();
  return useMemo(() => {
    const quotes = new Map(report?.quotes.map((q) => [q.securityUuid, q]));
    return (uuid, date) => {
      const quote = quotes.get(uuid);
      return quote && quote.date === date ? quoteTime(quote.quotedAt, locale) : undefined;
    };
  }, [report, locale]);
}

export function useLiveSettingsQuery() {
  const { authenticated } = useAuth();
  return useQuery({
    queryKey: ['live-settings'],
    queryFn: () => api.getLiveSettings(),
    enabled: authenticated,
    staleTime: 30_000,
  });
}

export function useLiveSettingsMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (enabled: boolean) => api.setLiveSettings(enabled),
    onSuccess: (saved) => {
      queryClient.setQueryData(['live-settings'], saved);
      return queryClient.invalidateQueries({ queryKey: ['live'] });
    },
  });
}
