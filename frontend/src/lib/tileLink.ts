import type { Timeframe } from '@/api/types';
import { TIMEFRAME_KEYS } from '@/lib/dashboards';
import { isIsoDate } from '@/lib/dates';

/** Search params with the period and filter a link hands over; `from` and `to` only come with a `period` of its own dates. */
export const SCOPE_PARAMS = ['period', 'from', 'to', 'filter'] as const;

/** The day view (1D) as `period`; it is no timeframe, see `useDayView`. */
export const DAY_PERIOD = '1D';

/** `path` with more search params; those without a value are left out. */
export function withParams(path: string, params: Readonly<Record<string, string | null | undefined>>): string {
  const [pathname, search] = path.split('?');
  const query = new URLSearchParams(search);
  for (const [key, value] of Object.entries(params)) if (value) query.set(key, value);
  const text = query.toString();
  return text ? `${pathname}?${text}` : pathname;
}

/** The link to `path` that opens it with this period and filter. */
export function withScope(path: string, { timeframe, filter }: { timeframe?: Timeframe; filter?: string }): string {
  const period = typeof timeframe === 'object' ? { period: timeframe.code, from: timeframe.from, to: timeframe.to } : { period: timeframe };
  return withParams(path, { ...(timeframe && period), filter });
}

/** The period of such a link; null without one or with one nobody can show. */
export function linkedPeriod(params: URLSearchParams): Timeframe | typeof DAY_PERIOD | null {
  const code = params.get('period');
  if (!code) return null;
  if (code === DAY_PERIOD) return code;
  const preset = TIMEFRAME_KEYS.find((k) => k === code);
  if (preset) return preset;
  const [from, to] = [params.get('from'), params.get('to')];
  return isIsoDate(from) && isIsoDate(to) && from <= to ? { code, from, to } : null;
}
