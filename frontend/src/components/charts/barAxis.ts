import type { ChartThemeTokens } from './chartTheme';

/**
 * Shared category x-axis for period bar charts (earnings, fees, taxes).
 * Few bars keep labels centred directly under each bar; dense series always name the first and last period and pull
 * these labels inward, so none clips at the plot edges.
 */
export function categoryBarXAxis(labels: readonly string[], tokens: ChartThemeTokens): Record<string, unknown> {
  const edgeAlign = labels.length > 8 ? { showMinLabel: true, showMaxLabel: true, alignMinLabel: 'left', alignMaxLabel: 'right' } : {};
  return {
    type: 'category',
    data: labels,
    axisLine: { show: false },
    axisTick: { show: false },
    axisLabel: {
      color: tokens.mutedColor,
      fontSize: 10,
      hideOverlap: true,
      ...edgeAlign,
    },
  };
}
