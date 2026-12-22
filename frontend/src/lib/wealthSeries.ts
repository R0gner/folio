import type { WealthReport } from '@/api/types';

/** The series of the wealth chart in the order of its legend, tooltip and colours. */
export const WEALTH_SERIES = ['totalValue', 'investedCapital', 'gain', 'earnings', 'fees', 'taxes'] as const satisfies readonly (keyof WealthReport)[];

export type WealthSeries = (typeof WEALTH_SERIES)[number];

export const DEFAULT_WEALTH_SERIES: WealthSeries[] = ['totalValue', 'investedCapital', 'gain'];

export const isWealthSeriesList = (value: unknown): value is WealthSeries[] =>
  Array.isArray(value) && value.every((x) => (WEALTH_SERIES as readonly unknown[]).includes(x));

/** `shown` with one series switched, always in legend order. */
export const toggleWealthSeries = (shown: readonly WealthSeries[], series: WealthSeries): WealthSeries[] =>
  WEALTH_SERIES.filter((s) => (s === series ? !shown.includes(s) : shown.includes(s)));
