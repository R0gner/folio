import type { RefObject } from 'react';
import { clusterEvents, nearestCluster, type EventCluster } from '@/lib/chartEvents';
import type { ECharts } from './echartsCore';

export interface EventSnap {
  /** The booking spot that axis index `idx` belongs to (what the tooltip summarizes). */
  clusterAt: (idx: number) => EventCluster | null;
  /** The booking spot nearest to pointer x (chart px), when at most `maxPx` away. */
  clusterNearX: (x: number, maxPx: number) => EventCluster | null;
}

/** Booking spots for a category time axis with `count` points and bookings at the sorted, distinct `indices`. */
export function createEventSnap(chartRef: RefObject<ECharts | null>, count: number, indices: readonly number[]): EventSnap {
  let cached: { step: number; clusters: EventCluster[] } | null = null;

  const geometry = () => {
    const chart = chartRef.current;
    if (!chart || chart.isDisposed() || count < 2 || indices.length === 0) return null;
    const first = chart.convertToPixel({ xAxisIndex: 0 }, 0) as number;
    const last = chart.convertToPixel({ xAxisIndex: 0 }, count - 1) as number;
    const step = (last - first) / (count - 1);
    if (!(step > 0)) return null;
    if (!cached || cached.step !== step) cached = { step, clusters: clusterEvents(indices, step) };
    return { first, step, clusters: cached.clusters };
  };

  return {
    clusterNearX: (x, maxPx) => {
      const g = geometry();
      return g ? nearestCluster(g.clusters, (x - g.first) / g.step, maxPx / g.step) : null;
    },
    clusterAt: (idx) => {
      const g = geometry();
      if (g) return nearestCluster(g.clusters, idx, 0);
      return indices.includes(idx) ? { from: idx, to: idx } : null;
    },
  };
}

