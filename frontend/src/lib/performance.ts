import type { PerformanceSeriesPoint } from '@/api/types';

/** Whether there is anything to draw: a file without bookings answers with a zero for every day. */
export const hasPerformance = (series: readonly Pick<PerformanceSeriesPoint, 'totalValue' | 'investedCapital'>[]): boolean =>
  series.some((p) => p.totalValue !== 0 || p.investedCapital !== 0);
