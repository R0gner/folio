import { useContext } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { IS_DEMO_MODE, api } from '@/api/client';
import type { IsoDate, LiveGap, LiveReport } from '@/api/types';
import { useAuth } from '@/hooks/useAuth';
import { LiveContext } from '@/hooks/useLive';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import type { DayPeriod } from '@/hooks/useQueries';
import { dayBefore } from '@/lib/dates';

/** The day view (1D) of a page: the last day with prices, minute by minute, instead of the selected period. */
export interface DayView {
  /** False while live quotes are off: then there is no 1D at all. */
  offered: boolean;
  /** Whether there is a course of the day to show. */
  available: boolean;
  /** 1D is chosen and shown, or about to be (`loading`). Without a course the page keeps its period. */
  active: boolean;
  loading: boolean;
  /** The day itself, once known. */
  day?: DayPeriod;
  /** Why the source of the security has none. */
  gap?: LiveGap['reason'];
  open: () => void;
}

function useDay(state: { report: LiveReport | null; loading: boolean; day: IsoDate | null | undefined; hasCurve: boolean; gap?: LiveGap['reason'] }): DayView {
  const { dayView, setDayView } = usePortfolio();
  const { report, day, gap } = state;
  const available = state.hasCurve && Boolean(day);
  const loading = !IS_DEMO_MODE && dayView && !available && (state.loading || (report?.status === 'refreshing' && !gap));
  return {
    offered: !IS_DEMO_MODE && report?.status !== 'off',
    available,
    active: dayView && (available || loading),
    loading,
    day: dayView && available && day ? { from: dayBefore(day), to: day } : undefined,
    gap,
    open: () => setDayView(true),
  };
}

/** The day view of the selection. */
export function usePortfolioDay(): DayView {
  const { report, loading } = useContext(LiveContext);
  const { filter, currency } = usePortfolio();
  const current = report?.filter === filter && report.currency === currency ? report : null;
  return useDay({ report, loading: loading && !current, day: current?.day, hasCurve: current?.hasCurve ?? false });
}

/** The day view of one security; its page also asks for the quote (`useLiveFocus`). */
export function useSecurityDay(uuid: string | undefined): DayView {
  const { report, loading } = useContext(LiveContext);
  const quote = report?.quotes.find((q) => q.securityUuid === uuid);
  return useDay({
    report,
    loading: loading && !quote,
    day: quote?.date,
    hasCurve: quote?.hasCurve ?? false,
    gap: report?.gaps.find((g) => g.securityUuid === uuid)?.reason,
  });
}

// `LiveProvider` reloads both when a quote changed (`meta.live`).

export function useDayCurveQuery(enabled: boolean) {
  const { selectedFileId, filter, currency } = usePortfolio();
  const { authenticated } = useAuth();
  return useQuery({
    meta: { live: true },
    queryKey: ['live', selectedFileId, 'day', filter, currency],
    queryFn: () => api.getLiveDay(selectedFileId!, { filter, currency }),
    enabled: enabled && Boolean(selectedFileId) && authenticated,
    staleTime: 60_000,
    placeholderData: keepPreviousData,
  });
}

export function useSecurityDayQuery(uuid: string | undefined, enabled: boolean) {
  const { selectedFileId } = usePortfolio();
  const { authenticated } = useAuth();
  return useQuery({
    meta: { live: true },
    queryKey: ['live', selectedFileId, 'security', uuid],
    queryFn: () => api.getLiveSecurityDay(selectedFileId!, uuid!),
    enabled: enabled && Boolean(selectedFileId && uuid) && authenticated,
    staleTime: 60_000,
  });
}
