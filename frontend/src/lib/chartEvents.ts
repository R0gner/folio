/**
 * Bookings on a chart's time axis (cashflow bars, trade markers), grouped the way the eye sees them:
 * indices closer than a pixel are one spot. A scrubbing pointer snaps onto the nearest spot, so long
 * periods on a phone need no pixel-exact aim.
 */
export interface EventCluster {
  /** First and last axis index of the spot (inclusive). */
  from: number;
  to: number;
}

/**
 * Groups sorted, distinct axis indices into spots of less than a pixel width; `pxPerIndex` is the axis' pixel
 * distance between two indices. A spot never grows past a pixel, so daily bookings stay apart pixel by pixel.
 */
export function clusterEvents(indices: readonly number[], pxPerIndex: number): EventCluster[] {
  const clusters: EventCluster[] = [];
  for (const i of indices) {
    const last = clusters[clusters.length - 1];
    if (last && (i - last.from) * pxPerIndex < 1) last.to = i;
    else clusters.push({ from: i, to: i });
  }
  return clusters;
}

/**
 * The spot nearest to axis position `pos` (fractional index), when it is at most `maxDist` indices away.
 * A position inside a spot is at distance 0.
 */
export function nearestCluster(clusters: readonly EventCluster[], pos: number, maxDist: number): EventCluster | null {
  let lo = 0;
  let hi = clusters.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (clusters[mid].to < pos) lo = mid + 1;
    else hi = mid;
  }
  let best: EventCluster | null = null;
  let bestDist = Infinity;
  for (const c of [clusters[lo - 1], clusters[lo]]) {
    if (!c) continue;
    const dist = pos < c.from ? c.from - pos : pos > c.to ? pos - c.to : 0;
    if (dist <= maxDist && dist < bestDist) {
      best = c;
      bestDist = dist;
    }
  }
  return best;
}

/**
 * Axis indices that fall into the same pixel column as `idx` (inclusive), for an axis whose index 0 sits at
 * `firstPx` with `pxPerIndex` between indices. With a pixel or more per index that is `idx` alone.
 */
export function pixelColumnSpan(idx: number, firstPx: number, pxPerIndex: number, count: number): EventCluster {
  if (!(pxPerIndex > 0) || pxPerIndex >= 1) return { from: idx, to: idx };
  const col = Math.floor(firstPx + idx * pxPerIndex + 1e-9);
  const from = Math.max(0, Math.ceil((col - firstPx) / pxPerIndex - 1e-9));
  const to = Math.min(count - 1, Math.ceil((col + 1 - firstPx) / pxPerIndex - 1e-9) - 1);
  return { from: Math.min(from, idx), to: Math.max(to, idx) };
}
