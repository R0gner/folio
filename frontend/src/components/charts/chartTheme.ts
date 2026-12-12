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

export const CHART_POSITIVE = '#22c55e';
export const CHART_NEGATIVE = '#ef4444';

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

export function getChartThemeTokens(theme: 'dark' | 'light'): ChartThemeTokens {
  if (theme === 'dark') {
    return {
      textColor: '#f3f4f6',
      mutedColor: '#9ca3af',
      borderColor: '#222631',
      tooltipBg: 'rgba(18, 20, 26, 0.96)',
      tooltipBorder: '#313647',
      accent: '#818cf8',
      positive: CHART_POSITIVE,
      negative: CHART_NEGATIVE,
    };
  }
  return {
    textColor: '#1f1f1d',
    mutedColor: '#575652',
    borderColor: '#e6e5e1',
    tooltipBg: 'rgba(255, 255, 255, 0.97)',
    tooltipBorder: '#d3d2cc',
    accent: '#4f46e5',
    positive: '#16a34a',
    negative: '#dc2626',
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
