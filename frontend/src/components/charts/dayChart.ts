import type { RefObject } from 'react';
import type { IsoDate } from '@/api/types';
import type { DisplayLocale } from '@/lib/format';
import { aboveLineTooltipPosition, type ChartThemeTokens } from './chartTheme';
import type { ECharts } from './echartsCore';
import { estimatedAxisWidth, timeAxisLabels } from './timeAxis';

const GRID_TOP_PX = 10;

/** Grid, day axis and scrubbing tooltip of a chart with one point per day. */
export function dayChartFrame({
  chartRef,
  dates,
  lineMax,
  locale,
  tokens,
  tooltip,
}: {
  chartRef: RefObject<ECharts | null>;
  dates: IsoDate[];
  /** Highest value drawn: the tooltip stays above it. */
  lineMax: number;
  locale: DisplayLocale;
  tokens: ChartThemeTokens;
  /** HTML for the day under the finger or pointer. */
  tooltip: (index: number) => string;
}) {
  const axisLabels = timeAxisLabels(dates, locale, estimatedAxisWidth());
  return {
    animationDuration: 250,
    // No point morphing on a new period; EChart fades the new chart in instead.
    animationDurationUpdate: 0,
    grid: { top: GRID_TOP_PX, right: 8, bottom: 6, left: 10, containLabel: true },
    tooltip: {
      trigger: 'axis',
      triggerOn: 'mousemove',
      confine: false,
      appendTo: 'body',
      transitionDuration: 0,
      position: aboveLineTooltipPosition(chartRef, lineMax, GRID_TOP_PX),
      extraCssText:
        'z-index: 45; pointer-events: none; padding: 6px 10px; border-radius: 8px; box-shadow: 0 4px 16px rgba(0,0,0,0.22); max-width: 260px;',
      axisPointer: { type: 'line', lineStyle: { type: 'dashed', color: tokens.mutedColor, width: 1 } },
      backgroundColor: tokens.tooltipBg,
      borderColor: tokens.tooltipBorder,
      borderWidth: 1,
      textStyle: { color: tokens.textColor, fontSize: 12 },
      formatter: (params: unknown) => {
        const first = (Array.isArray(params) ? params[0] : undefined) as { dataIndex?: number } | undefined;
        return first ? tooltip(first.dataIndex ?? 0) : '';
      },
    },
    xAxis: {
      type: 'category',
      data: dates,
      boundaryGap: false,
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: {
        color: tokens.mutedColor,
        fontSize: 10,
        margin: 10,
        hideOverlap: true,
        interval: (index: number) => axisLabels.interval(index),
        formatter: (val: IsoDate) => axisLabels.formatter(val),
      },
    },
  };
}
