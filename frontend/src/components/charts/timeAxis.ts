import type { IsoDate } from '@/api/types';
import { BELOW_TABLET, FROM_DESKTOP, matchesMedia } from '@/lib/breakpoints';
import { isoDateDayNumber } from '@/lib/dates';
import { formatAxisDate, type DisplayLocale } from '@/lib/format';

type Unit = 'day' | 'month' | 'year';

/** Label spacings from fine to coarse; the first that fits the chart width wins. */
const STEPS: { unit: Unit; key: (y: number, m: number, d: number, dayNo: number) => number }[] = [
  // Weeks start on Monday (day 0, 1970-01-01, was a Thursday).
  { unit: 'day', key: (_y, _m, _d, n) => Math.floor((n + 3) / 7) },
  { unit: 'day', key: (_y, _m, _d, n) => Math.floor((n + 3) / 14) },
  { unit: 'day', key: (y, m, d) => y * 24 + (m - 1) * 2 + (d >= 16 ? 1 : 0) },
  { unit: 'month', key: (y, m) => y * 12 + m - 1 },
  { unit: 'month', key: (y, m) => Math.floor((y * 12 + m - 1) / 2) },
  { unit: 'month', key: (y, m) => Math.floor((y * 12 + m - 1) / 3) },
  { unit: 'month', key: (y, m) => Math.floor((y * 12 + m - 1) / 6) },
  { unit: 'year', key: (y) => y },
  { unit: 'year', key: (y) => Math.floor(y / 2) },
  { unit: 'year', key: (y) => Math.floor(y / 5) },
  { unit: 'year', key: (y) => Math.floor(y / 10) },
];

/** Room one label needs (px), and the share of the axis at each end kept free so no label hangs over the edge. */
const LABEL_PX = 50;
const EDGE_SHARE = 0.04;

/**
 * Even, calendar-aligned labels for a daily category axis: weeks or half months on short ranges ("1.3."),
 * months on medium ones ("Jun 26"), years on long ones ("2026"). Labels sit on the first day of each
 * period; none close to either end, so the plot can run to the edges.
 */
export function timeAxisLabels(dates: IsoDate[], locale: DisplayLocale, axisWidthPx: number) {
  const parts = dates.map((iso) => ({
    y: Number(iso.slice(0, 4)),
    m: Number(iso.slice(5, 7)),
    d: Number(iso.slice(8, 10)),
    n: isoDateDayNumber(iso),
  }));
  // At most a dozen: a wide desktop chart gets months on 1Y, not half months.
  const target = Math.min(12, Math.max(2, Math.floor(axisWidthPx / LABEL_PX)));
  const edge = Math.ceil(dates.length * EDGE_SHARE);
  let shown = new Set<number>();
  let unit: Unit = 'year';
  for (const step of STEPS) {
    const picked = new Set<number>();
    for (let i = 1; i < parts.length; i++) {
      const a = parts[i - 1];
      const b = parts[i];
      if (step.key(a.y, a.m, a.d, a.n) === step.key(b.y, b.m, b.d, b.n)) continue;
      if (i < edge || i > parts.length - 1 - edge) continue;
      picked.add(i);
    }
    shown = picked;
    unit = step.unit;
    if (picked.size <= target) break;
  }
  return {
    unit,
    interval: (index: number) => shown.has(index),
    formatter: (value: IsoDate) => formatAxisDate(value, locale, unit),
  };
}

/** Approximate plot width before the chart is laid out: full width minus padding, from desktop also minus the sidebar. */
export function estimatedAxisWidth(): number {
  if (typeof window === 'undefined') return 600;
  const w = window.innerWidth;
  if (matchesMedia(BELOW_TABLET)) return w - 70;
  return matchesMedia(FROM_DESKTOP) ? Math.min(w - 320, 1200) : w - 96;
}
