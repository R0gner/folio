import type { RefObject } from 'react';
import { clusterEvents, nearestCluster, pixelColumnSpan, type EventCluster } from '@/lib/chartEvents';
import type { ECharts } from './echartsCore';

/** How far (px) a scrubbing pointer is pulled onto a booking day. */
const MAGNET_PX = 12;

export interface EventSnap {
  /** Pointer x (chart px) moved onto the nearest booking spot within reach; unchanged otherwise. */
  snapX: (x: number) => number;
  /** The booking spot that axis index `idx` belongs to (what the tooltip summarizes). */
  clusterAt: (idx: number) => EventCluster | null;
}

/** Magnet for a category time axis with `count` points and bookings at the sorted, distinct `indices`. */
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
    snapX: (x) => {
      const g = geometry();
      if (!g) return x;
      const c = nearestCluster(g.clusters, (x - g.first) / g.step, MAGNET_PX / g.step);
      return c ? g.first + c.to * g.step : x;
    },
    clusterAt: (idx) => {
      const g = geometry();
      if (g) return nearestCluster(g.clusters, idx, 0);
      return indices.includes(idx) ? { from: idx, to: idx } : null;
    },
  };
}

/** Pixel columns of a category time axis with `count` points: which indices the pointer covers at once. */
export function createPixelColumns(chartRef: RefObject<ECharts | null>, count: number): (idx: number) => EventCluster {
  return (idx) => {
    const chart = chartRef.current;
    if (!chart || chart.isDisposed() || count < 2) return { from: idx, to: idx };
    const first = chart.convertToPixel({ xAxisIndex: 0 }, 0) as number;
    const last = chart.convertToPixel({ xAxisIndex: 0 }, count - 1) as number;
    return pixelColumnSpan(idx, first, (last - first) / (count - 1), count);
  };
}
