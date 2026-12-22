import { createContext, useContext, useEffect, useMemo } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { IS_DEMO_MODE, api } from '@/api/client';
import type { IsoDate, LiveGap, LiveReport, YahooOffer } from '@/api/types';
import { useAuth } from '@/hooks/useAuth';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useCanWrite } from '@/hooks/useQueries';
import { pastDayName } from '@/lib/dayChange';
import { formatDate, formatPrice } from '@/lib/format';
import { quoteTime, type LiveScope } from '@/lib/liveQuotes';

const RETRY_AFTER_ERROR = 60_000;

export interface LiveContextValue {
  /** The last answer for the open file; its `filter` is that of the app, not of a dashboard tile. */
  report: LiveReport | null;
  /** No answer yet for the open file and filter. */
  loading: boolean;
  /** Adds what one part of the page needs; the returned function takes it back. */
  addScope: (scope: LiveScope) => () => void;
}

export const LiveContext = createContext<LiveContextValue>({ report: null, loading: false, addScope: () => () => undefined });

/** The live state for `filter`: refetched as the server says while the page is visible, never in the background. */
export function useLiveReport(filter: string, scope: LiveScope): { report: LiveReport | null; loading: boolean } {
  const { selectedFileId, currency } = usePortfolio();
  const { authenticated } = useAuth();
  const { data, isLoading, isPlaceholderData } = useQuery({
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
  return { report: data?.fileId === selectedFileId ? (data ?? null) : null, loading: isLoading || isPlaceholderData };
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
    return { time: quoteTime(report.quotedAt, report.day, locale), gaps: report.gaps };
  }, [report, filter, currency, locale]);
}

/** Held securities without a live quote, also when none has one. */
export function useLiveGaps(): readonly LiveGap[] {
  return useContext(LiveContext).report?.gaps ?? [];
}

/** The live quote of one security of the file, or why it has none; while mounted it is loaded. */
export function useLiveSecurity(uuid: string): { quote?: { price: number; when: string }; gap?: LiveGap['reason'] } {
  const { report } = useContext(LiveContext);
  const { locale } = usePortfolio();
  useLiveScope({ securities: uuid });
  const quote = report?.quotes.find((q) => q.securityUuid === uuid);
  return {
    quote: quote && { price: quote.price, when: quoteTime(quote.quotedAt, quote.date, locale) ?? formatDate(quote.date, locale) },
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
      return quote && quote.date === date ? quoteTime(quote.quotedAt, date, locale) : undefined;
    };
  }, [report, locale]);
}

/** Price and time of the live quote of a security, or its day when that is not today: `€189.92 · 14:30`. */
export function useQuoteTexts(): (uuid: string) => string | undefined {
  const { report } = useContext(LiveContext);
  const { locale } = usePortfolio();
  return useMemo(() => {
    const quotes = new Map(report?.quotes.map((q) => [q.securityUuid, q]));
    return (uuid) => {
      const quote = quotes.get(uuid);
      if (!quote) return undefined;
      const when = quoteTime(quote.quotedAt, quote.date, locale) ?? pastDayName(quote.date, locale);
      return [formatPrice(quote.price, quote.currency, locale), when].filter(Boolean).join(' · ');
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

/** Held securities Yahoo could give a live quote, asked for only when there are some and somebody could accept. */
export function useYahooOffer(gaps: readonly LiveGap[]) {
  const { selectedFileId } = usePortfolio();
  const canWrite = useCanWrite();
  const { data } = useQuery({
    queryKey: ['yahoo-offer', selectedFileId],
    queryFn: () => api.getYahooOffer(selectedFileId!),
    enabled: canWrite && Boolean(selectedFileId) && gaps.some((g) => g.reason === 'end-of-day-only' || g.reason === 'needs-plan'),
    staleTime: 5 * 60_000,
  });
  return data && gaps.length > 0 && data.securities.length > 0 ? data : undefined;
}

/** Switches these securities, or declines the offer without any. */
export function useAnswerYahooOffer() {
  const { selectedFileId } = usePortfolio();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (securityUuids: string[]) => api.answerYahooOffer(selectedFileId!, securityUuids),
    onSuccess: (answer) => {
      if (answer.switched.length > 0) return queryClient.invalidateQueries();
      queryClient.setQueryData<YahooOffer>(['yahoo-offer', answer.fileId], (offer) => offer && { ...offer, answered: true });
      return queryClient.invalidateQueries({ queryKey: ['yahoo-offer', answer.fileId] });
    },
  });
}
