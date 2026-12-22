import { useEffect, useMemo, useRef } from 'react';
import type { EChartsCoreOption } from 'echarts/core';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { parseTimestamp } from '@/lib/dates';
import { escapeHtml, formatTime } from '@/lib/format';
import { EChart } from './EChart';
import type { ECharts } from './echartsCore';
import { aboveLineTooltipPosition, baselineVisualMap, getChartThemeTokens } from './chartTheme';

const GRID_TOP_PX = 10;

export interface DayChartPoint {
  time: string;
  value: number | null;
}

interface DayChartProps {
  points: readonly DayChartPoint[];
  /** The value before the day; green above, red below. */
  baseline: number;
  baselineLabel: string;
  /** Trading hours: the axis covers them, also what is still to come. */
  opensAt?: string | null;
  closesAt?: string | null;
  formatAxis: (value: number) => string;
  /** Figure and smaller second line of the popup; without it only the crosshair shows. */
  popup?: (index: number) => { value: string; detail?: string };
  /** The point under finger or mouse. Pass a stable function. */
  onScrub?: (index: number | null) => void;
  ariaLabel: string;
  className?: string;
}

const millis = (time: string) => parseTimestamp(time).getTime();

/** One day on a time axis in the browser's time zone. `PerformanceChart` and `PriceHistoryChart` have days instead. */
export function DayChart({
  points,
  baseline,
  baselineLabel,
  opensAt,
  closesAt,
  formatAxis,
  popup,
  onScrub,
  ariaLabel,
  className,
}: DayChartProps) {
  const { theme, locale } = usePortfolio();
  const chartRef = useRef<ECharts | null>(null);

  const option = useMemo<EChartsCoreOption>(() => {
    const tokens = getChartThemeTokens(theme);
    const times = points.map((p) => millis(p.time));
    // Trades outside the stated hours (pre-market, auctions) widen the axis.
    const start = Math.min(...times, ...(opensAt ? [millis(opensAt)] : []));
    const end = Math.max(...times, ...(closesAt ? [millis(closesAt)] : []));
    const last = points[points.length - 1]?.value ?? baseline;
    const lineMax = points.reduce((max, p) => Math.max(max, p.value ?? max), baseline);
    return {
      animationDuration: 250,
      animationDurationUpdate: 0,
      visualMap: baselineVisualMap(baseline, tokens.positive, tokens.negative),
      grid: { top: GRID_TOP_PX, right: 8, bottom: 6, left: 10, containLabel: true },
      tooltip: {
        trigger: 'axis',
        triggerOn: 'mousemove',
        showContent: Boolean(popup),
        confine: false,
        appendTo: 'body',
        transitionDuration: 0,
        position: aboveLineTooltipPosition(chartRef, lineMax, GRID_TOP_PX),
        extraCssText:
          'z-index: 45; pointer-events: none; padding: 6px 10px; border-radius: 8px; box-shadow: 0 4px 16px rgba(0,0,0,0.22); max-width: 280px;',
        axisPointer: { type: 'line', snap: true, label: { show: false }, lineStyle: { type: 'dashed', color: tokens.mutedColor, width: 1 } },
        backgroundColor: tokens.tooltipBg,
        borderColor: tokens.tooltipBorder,
        borderWidth: 1,
        textStyle: { color: tokens.textColor, fontSize: 12 },
        formatter: (params: unknown) => {
          const index = (Array.isArray(params) ? (params as { dataIndex?: number }[]) : [])[0]?.dataIndex;
          const point = index === undefined ? undefined : points[index];
          if (index === undefined || !point || !popup) return '';
          const { value, detail } = popup(index);
          const color = (point.value ?? baseline) >= baseline ? tokens.positive : tokens.negative;
          return `<div style="font-variant-numeric:tabular-nums;line-height:1.3">
            <div style="font-size:11px;color:${tokens.mutedColor}">${escapeHtml(formatTime(point.time, locale))}</div>
            <div style="font-size:15px;font-weight:700;color:${color}">${escapeHtml(value)}</div>
            ${detail ? `<div style="font-size:11px;color:${tokens.mutedColor}">${escapeHtml(detail)}</div>` : ''}
          </div>`;
        },
      },
      xAxis: {
        type: 'time',
        min: start,
        max: end,
        axisLine: { show: false },
        axisTick: { show: false },
        splitLine: { show: false },
        axisLabel: {
          color: tokens.mutedColor,
          fontSize: 10,
          margin: 10,
          hideOverlap: true,
          formatter: (value: number) => formatTime(value, locale),
        },
      },
      yAxis: {
        type: 'value',
        scale: true,
        // Room for the label of the baseline when that is the lowest or highest value.
        boundaryGap: ['8%', '4%'],
        splitLine: { lineStyle: { color: tokens.borderColor, type: 'dashed' } },
        axisLabel: { color: tokens.mutedColor, fontSize: 10, formatter: formatAxis },
      },
      series: [
        {
          type: 'line',
          data: points.map((p, i) => [times[i], p.value]),
          showSymbol: points.length === 1,
          lineStyle: { width: 2 },
          itemStyle: { color: last >= baseline ? tokens.positive : tokens.negative },
          areaStyle: { origin: baseline, opacity: 0.14 },
          z: 3,
        },
        {
          type: 'line',
          data: [
            { value: [start, baseline], symbol: 'none' },
            {
              value: [end, baseline],
              symbolSize: 0.1,
              label: {
                show: true,
                formatter: baselineLabel,
                position: last >= baseline ? 'bottom' : 'top',
                align: 'right',
                color: tokens.mutedColor,
                fontSize: 10,
              },
            },
          ],
          silent: true,
          animation: false,
          tooltip: { show: false },
          lineStyle: { type: 'dashed', color: tokens.mutedColor, width: 1 },
          itemStyle: { color: tokens.mutedColor },
          z: 2,
        },
      ],
    };
  }, [points, baseline, baselineLabel, opensAt, closesAt, formatAxis, popup, theme, locale]);

  useEffect(() => {
    const chart = chartRef.current;
    if (!onScrub || !chart || chart.isDisposed()) return;
    const times = points.map((p) => millis(p.time));
    const onAxisPointer = (e: unknown) => {
      const at = (e as { axesInfo?: { axisDim?: string; value?: number }[] }).axesInfo?.find((a) => a.axisDim === 'x')?.value;
      if (typeof at !== 'number') return onScrub(null);
      let nearest = 0;
      times.forEach((time, i) => {
        if (Math.abs(time - at) < Math.abs(times[nearest] - at)) nearest = i;
      });
      onScrub(nearest);
    };
    chart.on('updateAxisPointer', onAxisPointer);
    return () => {
      if (!chart.isDisposed()) chart.off('updateAxisPointer', onAxisPointer);
      onScrub(null);
    };
  }, [onScrub, points]);

  return <EChart option={option} className={className} ariaLabel={ariaLabel} touchScrub chartRef={chartRef} />;
}
