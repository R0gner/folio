import type { RefObject } from 'react';
import type { WealthSeries } from '@/lib/wealthSeries';
import type { ECharts } from './echartsCore';

export const CHART_PALETTE = [
  '#6366f1', // indigo
  '#10b981', // emerald
  '#3b82f6', // blue
  '#f59e0b', // amber
  '#ec4899', // pink
  '#8b5cf6', // violet
  '#06b6d4', // cyan
  '#f97316', // orange
  '#14b8a6', // teal
  '#84cc16', // lime
];

/** Colour of a year in a comparison of years, 0 = the newest one; without the hues that look alike as thin lines. */
const YEAR_COLORS = [0, 1, 3, 4, 6].map((i) => CHART_PALETTE[i]);
export const comparedYearColor = (index: number): string => YEAR_COLORS[index % YEAR_COLORS.length];

const CHART_POSITIVE = '#22c55e';
const CHART_NEGATIVE = '#ef4444';

export interface ChartThemeTokens {
  textColor: string;
  mutedColor: string;
  borderColor: string;
  tooltipBg: string;
  tooltipBorder: string;
  accent: string;
  positive: string;
  negative: string;
}

/**
 * Chart theme tokens aligned with `frontend/src/index.css` (`--folio-*` CSS custom properties).
 * Neutral UI tones (`textColor`, `mutedColor`, `borderColor`, `tooltipBg`, `tooltipBorder`, `accent`)
 * mirror `index.css` directly so charts stay synchronized across live theme switches.
 * `positive` and `negative` stay intentionally more saturated than the text tokens so thin chart
 * strokes and area gradients remain legible on both surfaces.
 */
export function getChartThemeTokens(theme: 'dark' | 'light'): ChartThemeTokens {
  if (theme === 'dark') {
    return {
      textColor: '#f3f4f6', // --folio-fg
      mutedColor: '#8b91a0', // --folio-fg-muted
      borderColor: '#222631', // --folio-border
      tooltipBg: 'rgba(18, 20, 26, 0.96)', // --folio-surface (#12141a)
      tooltipBorder: '#313647', // --folio-border-strong
      accent: '#818cf8', // --folio-accent
      positive: CHART_POSITIVE,
      negative: CHART_NEGATIVE,
    };
  }
  return {
    textColor: '#1f1f1d', // --folio-fg
    mutedColor: '#686762', // --folio-fg-muted
    borderColor: '#e6e5e1', // --folio-border
    tooltipBg: 'rgba(255, 255, 255, 0.97)', // --folio-surface (#ffffff)
    tooltipBorder: '#d3d2cc', // --folio-border-strong
    accent: '#4f46e5', // --folio-accent
    positive: '#16a34a',
    negative: '#dc2626',
  };
}

/** Value and invested capital look as on the overview; the others keep one colour whatever their sign. */
export function wealthColor(series: WealthSeries, tokens: ChartThemeTokens): string {
  switch (series) {
    case 'totalValue':
      return tokens.accent;
    case 'investedCapital':
      return tokens.mutedColor;
    case 'gain':
      return CHART_PALETTE[1];
    case 'earnings':
      return CHART_PALETTE[3];
    case 'fees':
      return CHART_PALETTE[4];
    case 'taxes':
      return CHART_PALETTE[6];
  }
}

/** Tooltip edge distance (px) from the screen edges. */
const TOOLTIP_EDGE_PX = 4;

/**
 * Tooltip positioner that keeps the line free: the tooltip's bottom edge sits halfway between the top
 * of the plot (`gridTop`) and the highest value the chart draws (`lineMax`), so it reaches upwards out
 * of the chart over whatever sits above it (rendered with `appendTo: 'body'`, `confine: false`).
 * Horizontally it follows the pointer, clamped to the screen. `fullHeight` gives the height the
 * tooltip can grow to: its top edge is placed for that height, so a shorter tooltip only ends higher
 * and the top never jumps while scrubbing.
 */
export function aboveLineTooltipPosition(
  chartRef: RefObject<ECharts | null>,
  lineMax: number,
  gridTop: number,
  fullHeight?: (dom: HTMLElement, boxH: number) => number,
) {
  return (
    point: [number, number],
    _params: unknown,
    dom: HTMLElement,
    _rect: unknown,
    size: { contentSize: [number, number]; viewSize: [number, number] },
  ): [number, number] => {
    const [boxW, boxH] = size.contentSize;
    const chart = chartRef.current;
    if (!chart || chart.isDisposed()) return [Math.max(0, point[0] - boxW / 2), TOOLTIP_EDGE_PX];
    const rect = chart.getDom().getBoundingClientRect();
    const maxPx = chart.convertToPixel({ yAxisIndex: 0 }, lineMax) as number;
    const bottom = Number.isFinite(maxPx) ? (gridTop + maxPx) / 2 : gridTop;
    const height = fullHeight ? Math.max(boxH, fullHeight(dom, boxH)) : boxH;
    const y = Math.max(bottom - height, TOOLTIP_EDGE_PX - rect.top);
    const viewW = document.documentElement.clientWidth;
    const minX = TOOLTIP_EDGE_PX - rect.left;
    const maxX = viewW - rect.left - boxW - TOOLTIP_EDGE_PX;
    return [Math.max(minX, Math.min(maxX, point[0] - boxW / 2)), y];
  };
}

/**
 * Scalable Capital-style top-pinned tooltip positioner:
 * overlaps the top edge of the chart (y = 2px) and tracks X horizontally clamped inside bounds.
 */
export function topPinnedTooltipPosition(
  point: [number, number],
  _params: unknown,
  _dom: HTMLElement,
  _rect: unknown,
  size: { contentSize: [number, number]; viewSize: [number, number] },
): [number, number] {
  const [boxW] = size.contentSize;
  const [viewW] = size.viewSize;
  const x = Math.max(4, Math.min(viewW - boxW - 4, point[0] - boxW / 2));
  return [x, 2];
}

/**
 * Line and area above the baseline in `positive`, below in `negative`, by value (visualMap) rather than
 * by a gradient over the shape: the split stays right while the chart zooms (period transitions).
 */
const BASELINE_SPAN = 1e12;

export function baselineVisualMap(baseline: number, positive: string, negative: string, minBound?: number) {
  return {
    type: 'piecewise',
    show: false,
    seriesIndex: 0,
    // Finite bounds: with open-ended pieces ECharts finds no gradient stops for a line and throws.
    // On a logarithmic axis the lower bound must stay strictly positive (log(<=0) is NaN).
    pieces: [
      { gte: baseline, lte: baseline + BASELINE_SPAN, color: positive },
      { gte: minBound ?? baseline - BASELINE_SPAN, lt: baseline, color: negative },
    ],
  };
}
