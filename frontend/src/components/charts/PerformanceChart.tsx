import { useEffect, useMemo, useRef } from 'react';
import type { EChartsCoreOption } from 'echarts/core';
import { useTranslation } from 'react-i18next';
import type { IsoDate, PerformanceCashflow, PerformanceSeriesPoint } from '@/api/types';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { areAmountsHidden, escapeHtml, formatCompactAxis, formatCurrency, formatDate, formatPercent, formatPercentAxis } from '@/lib/format';
import { EChart } from './EChart';
import type { ECharts } from './echartsCore';
import { estimatedAxisWidth, timeAxisLabels } from './timeAxis';
import { aboveLineTooltipPosition, baselineVisualMap, getChartThemeTokens } from './chartTheme';
import { createEventSnap } from './eventSnap';

/** Mouse reach (px) around a cashflow bar: bars are 1-8 px wide, too thin to hit exactly. */
const BAR_HIT_PX = 4;
const BAR_MIN_HIT_HEIGHT_PX = 16;
const MAX_BAR_LINES = 12;
const GRID_TOP_PX = 10;

interface PerformanceChartProps {
  series: PerformanceSeriesPoint[];
  cashflows?: PerformanceCashflow[];
  mode: 'percent' | 'value';
  currency: string;
  className?: string;
  /** Name of the main line between others: that of the applied filter; without one it is the user's portfolio. */
  portfolioName?: string | null;
  /** Lines to compare with, only drawn in percent mode; the portfolio then has a fixed colour too. */
  benchmarks?: readonly ChartBenchmark[];
}

export interface ChartBenchmark {
  name: string;
  color: string;
  /** Accumulated return per point of `series`. */
  values: readonly (number | null)[];
}

const NO_BENCHMARKS: readonly ChartBenchmark[] = [];


export function PerformanceChart({
  series,
  cashflows,
  mode,
  currency,
  className,
  portfolioName,
  benchmarks = NO_BENCHMARKS,
}: PerformanceChartProps) {
  const { theme, locale } = usePortfolio();
  const { t } = useTranslation();
  const chartRef = useRef<ECharts | null>(null);
  const finePointer = useMediaQuery('(pointer: fine)');
  // Mouse position over the chart (never set by touch), for the bar hover.
  const mouseRef = useRef<{ x: number; y: number } | null>(null);
  const barAtMouseRef = useRef<() => { from: number } | null>(() => null);
  useEffect(() => {
    const el = chartRef.current?.getDom();
    if (!el) return;
    // ECharts redraws an axis tooltip only when the hovered day changes; entering or leaving a bar
    // on the same day hides it, and the mouse move that follows draws it afresh.
    let lastBar = -1;
    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      const rect = el.getBoundingClientRect();
      mouseRef.current = { x: e.clientX - rect.left, y: e.clientY - rect.top };
      const bar = barAtMouseRef.current()?.from ?? -1;
      const chart = chartRef.current;
      if (bar !== lastBar && chart && !chart.isDisposed()) chart.dispatchAction({ type: 'hideTip' });
      lastBar = bar;
    };
    const onLeave = () => {
      mouseRef.current = null;
      lastBar = -1;
    };
    el.addEventListener('pointermove', onMove, { capture: true });
    el.addEventListener('pointerleave', onLeave);
    return () => {
      el.removeEventListener('pointermove', onMove, { capture: true });
      el.removeEventListener('pointerleave', onLeave);
    };
  }, []);

  const { option, barAtMouse } = useMemo(() => {
    const tokens = getChartThemeTokens(theme);
    const dates = series.map((p) => p.date);
    const primaryData =
      mode === 'percent'
        ? series.map((p) => p.accumulatedReturn)
        : series.map((p) => p.totalValue);

    const baseline =
      mode === 'percent' ? 0 : series.length > 0 ? series[0].totalValue : 0;

    const lastVal = (primaryData.length > 0 ? primaryData[primaryData.length - 1] : null) ?? baseline;
    const compared = mode === 'percent' ? benchmarks : NO_BENCHMARKS;
    const comparing = compared.length > 0;
    const dotColor = comparing ? tokens.accent : lastVal >= baseline ? tokens.positive : tokens.negative;

    const investedData = series.map((p) => p.investedCapital);

    // Cashflow days by series index (a day without a series point goes to the next point).
    const cashflowsAt = new Map<number, PerformanceCashflow[]>();
    let maxAbsCashflow = 0;
    if (mode === 'value' && cashflows && cashflows.length > 0) {
      const sorted = cashflows.filter((cf) => cf.netAmount !== 0).sort((a, b) => a.date.localeCompare(b.date));
      let i = 0;
      for (const cf of sorted) {
        while (i < dates.length && dates[i] < cf.date) i++;
        if (i >= dates.length) break;
        const list = cashflowsAt.get(i);
        if (list) list.push(cf);
        else cashflowsAt.set(i, [cf]);
      }
      for (const list of cashflowsAt.values()) {
        const abs = Math.abs(list.reduce((sum, cf) => sum + cf.netAmount, 0));
        if (abs > maxAbsCashflow) maxAbsCashflow = abs;
      }
    }
    const hasCashflowBars = mode === 'value' && maxAbsCashflow > 0;

    // Cashflow days closer than a pixel are one spot; a mouse over a spot's bar lists its bookings.
    const spots = createEventSnap(chartRef, dates.length, [...cashflowsAt.keys()].sort((a, b) => a - b));
    const barAtMouse = (): { from: number; to: number } | null => {
      const mouse = mouseRef.current;
      const chart = chartRef.current;
      if (!mouse || !hasCashflowBars || !chart || chart.isDisposed()) return null;
      const spot = spots.clusterNearX(mouse.x, BAR_HIT_PX);
      if (!spot) return null;
      let top = 0;
      for (let i = spot.from; i <= spot.to; i++) {
        const net = Math.abs((cashflowsAt.get(i) ?? []).reduce((sum, cf) => sum + cf.netAmount, 0));
        if (net > top) top = net;
      }
      const topPx = chart.convertToPixel({ yAxisIndex: 1 }, top) as number;
      const bottomPx = chart.convertToPixel({ yAxisIndex: 1 }, 0) as number;
      // Small amounts draw flat bars; every bar is at least BAR_MIN_HIT_HEIGHT_PX tall for the mouse.
      const hitTop = Math.min(topPx - BAR_HIT_PX, bottomPx - BAR_MIN_HIT_HEIGHT_PX);
      return mouse.y >= hitTop && mouse.y <= bottomPx + BAR_HIT_PX ? spot : null;
    };

    const chartSeries: Record<string, unknown>[] = [
      {
        name:
          mode === 'percent'
            ? t('overview.performanceModePercent')
            : t('overview.totalValue'),
        type: 'line',
        yAxisIndex: 0,
        data: primaryData,
        showSymbol: false,
        smooth: 0.15,
        lineStyle: { width: 2 },
        itemStyle: { color: dotColor },
        // The area belongs to a single line; between several it would only hide them.
        ...(comparing ? {} : { areaStyle: { origin: baseline, opacity: 0.14 } }),
        z: 3,
      },
      {
        name: '__baseline__',
        type: 'line',
        yAxisIndex: 0,
        data: dates.map(() => baseline),
        silent: true,
        showSymbol: false,
        animation: false,
        tooltip: { show: false },
        lineStyle: { type: 'dashed', color: tokens.borderColor, width: 1 },
        itemStyle: { color: tokens.borderColor },
        z: 2,
      },
    ];

    for (const benchmark of compared) {
      chartSeries.push({
        name: benchmark.name,
        type: 'line',
        yAxisIndex: 0,
        data: benchmark.values,
        showSymbol: false,
        smooth: 0.15,
        lineStyle: { width: 1.75, color: benchmark.color },
        itemStyle: { color: benchmark.color },
        z: 2,
      });
    }

    if (mode === 'value') {
      chartSeries.push({
        name: t('overview.invested'),
        type: 'line',
        yAxisIndex: 0,
        data: investedData,
        showSymbol: false,
        smooth: 0.1,
        lineStyle: { width: 1.5, type: 'dashed', color: tokens.mutedColor },
        itemStyle: { color: tokens.mutedColor },
        z: 2,
      });

      if (hasCashflowBars) {
        chartSeries.push({
          name: '__cashflows__',
          type: 'bar',
          yAxisIndex: 1,
          barMaxWidth: 8,
          // Thin on phones (bars are only a hint there); a mouse needs a visible target.
          barMinWidth: finePointer ? 2 : 1,
          silent: true,
          tooltip: { show: false },
          z: 1,
          data: dates.map((_, i) => {
            const list = cashflowsAt.get(i);
            if (!list) return null;
            const net = list.reduce((sum, cf) => sum + cf.netAmount, 0);
            if (net === 0) return null;
            return {
              value: Math.abs(net),
              itemStyle: {
                color:
                  net > 0
                    ? 'rgba(148,163,184,0.38)'
                    : 'rgba(248,113,113,0.35)',
                borderRadius: [2, 2, 0, 0],
              },
            };
          }),
        });
      }
    }

    const yAxes: Record<string, unknown>[] = [
      {
        type: 'value',
        scale: true,
        splitLine: { lineStyle: { color: tokens.borderColor, type: 'dashed' } },
        axisLabel: {
          color: tokens.mutedColor,
          fontSize: 10,
          formatter: (val: number) =>
            mode === 'percent'
              ? formatPercentAxis(val, locale)
              : formatCompactAxis(val, currency, locale),
        },
      },
    ];

    if (hasCashflowBars) {
      // Hidden scale for the cashflow bars. `show: false` alone is not enough: with
      // grid.containLabel, ECharts still reserves room for this axis' labels on the right.
      yAxes.push({
        type: 'value',
        show: false,
        min: 0,
        max: maxAbsCashflow * 4.6,
        axisLabel: { show: false },
        axisLine: { show: false },
        axisTick: { show: false },
        splitLine: { show: false },
      });
    }

    // Highest point any line reaches: the tooltip's bottom edge sits halfway between it and the
    // top of the plot, so the line and its dot stay visible while scrubbing.
    let lineMax = baseline;
    for (const v of primaryData) if (v != null && v > lineMax) lineMax = v;
    for (const { values } of compared) for (const v of values) if (v != null && v > lineMax) lineMax = v;
    if (mode === 'value') for (const v of investedData) if (v != null && v > lineMax) lineMax = v;

    const axisLabels = timeAxisLabels(dates, locale, estimatedAxisWidth());

    const option: EChartsCoreOption = {
      animationDuration: 250,
      ...(comparing ? {} : { visualMap: baselineVisualMap(baseline, tokens.positive, tokens.negative) }),
      // No point morphing on a new period (it criss-crosses); EChart fades the new chart in instead.
      animationDurationUpdate: 0,
      grid: { top: GRID_TOP_PX, right: 8, bottom: 6, left: 10, containLabel: true },
      tooltip: {
        trigger: 'axis',
        triggerOn: 'mousemove',
        confine: false,
        appendTo: 'body',
        // No easing: the tooltip stays centred over the finger instead of trailing behind it.
        transitionDuration: 0,
        position: aboveLineTooltipPosition(chartRef, lineMax, GRID_TOP_PX),
        extraCssText:
          'z-index: 45; pointer-events: none; padding: 6px 10px; border-radius: 8px; box-shadow: 0 4px 16px rgba(0,0,0,0.22); max-width: 280px;',
        axisPointer: {
          type: 'line',
          lineStyle: { type: 'dashed', color: tokens.mutedColor, width: 1 },
        },
        backgroundColor: tokens.tooltipBg,
        borderColor: tokens.tooltipBorder,
        borderWidth: 1,
        textStyle: { color: tokens.textColor, fontSize: 12 },
        formatter: (params: unknown) => {
          const items = Array.isArray(params) ? params : [];
          if (items.length === 0) return '';
          const first = items[0] as { dataIndex?: number };
          const idx = first.dataIndex ?? 0;
          const pt = series[idx];
          if (!pt) return '';
          const dateLabel = formatDate(pt.date, locale);
          const primaryVal = (mode === 'percent' ? pt.accumulatedReturn : pt.totalValue) ?? baseline;
          const valColor = primaryVal >= baseline ? tokens.positive : tokens.negative;
          const amountsHidden = areAmountsHidden(locale);
          // Without amounts the return is the figure of both modes.
          if (mode === 'percent' || (amountsHidden && !barAtMouse())) {
            const ret = formatPercent(pt.accumulatedReturn, locale, { signed: true, isRatio: true });
            if (comparing) {
              const row = (color: string, name: string, value: number | null) =>
                `<div style="display:flex;align-items:center;gap:6px;font-size:12px"><span style="flex:none;width:8px;height:8px;border-radius:50%;background:${color}"></span><span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escapeHtml(name)}</span><span style="font-weight:600;padding-left:8px">${formatPercent(value, locale, { signed: true, isRatio: true })}</span></div>`;
              return `<div style="font-variant-numeric:tabular-nums;line-height:1.5;max-width:258px">
                <div style="font-size:11px;color:${tokens.mutedColor}">${dateLabel}</div>
                ${row(tokens.accent, portfolioName ?? t('overview.comparePortfolio'), pt.accumulatedReturn)}
                ${compared.map((b) => row(b.color, b.name, b.values[idx] ?? null)).join('')}
              </div>`;
            }
            const val = formatCurrency(pt.totalValue, currency, locale);
            return `<div style="font-variant-numeric:tabular-nums;line-height:1.3">
              <div style="font-size:11px;color:${tokens.mutedColor}">${dateLabel}</div>
              <div style="font-size:15px;font-weight:700;color:${(pt.accumulatedReturn ?? 0) >= 0 ? tokens.positive : tokens.negative}">${ret}</div>
              ${amountsHidden ? '' : `<div style="font-size:11px;color:${tokens.mutedColor}">${val}</div>`}
            </div>`;
          }
          const val = formatCurrency(pt.totalValue, currency, locale);
          const inv = formatCurrency(pt.investedCapital, currency, locale);

          // Mouse over a cashflow bar: its bookings one by one instead of the value.
          const bar = barAtMouse();
          if (bar) {
            const lines: string[] = [];
            for (let i = bar.from; i <= bar.to; i++) {
              for (const cf of cashflowsAt.get(i) ?? []) {
                const day = formatDate(cf.date, locale, 'short');
                const items = cf.items && cf.items.length > 0 ? cf.items : [{ type: '', label: '', amount: cf.netAmount }];
                for (const item of items) {
                  const typeLabel = item.type ? t(`transactions.types.${item.type}`, { defaultValue: item.type }) : '';
                  const amt = formatCurrency(item.amount, currency, locale, { signed: true });
                  lines.push(
                    `<div style="display:flex;justify-content:space-between;gap:12px;font-size:12px;white-space:nowrap"><span style="color:${tokens.mutedColor}">${day}${typeLabel ? ` · ${typeLabel}` : ''}</span>${amountsHidden ? '' : `<span style="color:${item.amount >= 0 ? tokens.textColor : tokens.negative}">${amt}</span>`}</div>`,
                  );
                }
              }
            }
            const shown =
              lines.length > MAX_BAR_LINES
                ? [...lines.slice(0, MAX_BAR_LINES - 1), `<div style="font-size:11px;color:${tokens.mutedColor}">${t('overview.moreBookings', { count: lines.length - MAX_BAR_LINES + 1 })}</div>`]
                : lines;
            return `<div style="font-variant-numeric:tabular-nums;line-height:1.5">${shown.join('')}</div>`;
          }

          return `<div style="font-variant-numeric:tabular-nums;line-height:1.3">
            <div style="font-size:11px;color:${tokens.mutedColor}">${dateLabel}</div>
            <div style="font-size:15px;font-weight:700;color:${valColor}">${val}</div>
            <div style="font-size:11px;color:${tokens.mutedColor}">${t('overview.investedShort')} ${inv}</div>
          </div>`;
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
          // Calendar-aligned labels (weeks, months or years by range), none at the very edges.
          interval: (index: number) => axisLabels.interval(index),
          formatter: (val: IsoDate) => axisLabels.formatter(val),
        },
      },
      yAxis: yAxes,
      series: chartSeries,
    };
    return { option, barAtMouse };
  }, [series, cashflows, mode, currency, theme, locale, t, finePointer, benchmarks, portfolioName]);

  useEffect(() => {
    barAtMouseRef.current = barAtMouse;
  }, [barAtMouse]);

  return (
    <EChart
      option={option}
      className={className}
      ariaLabel={t('overview.performanceChart')}
      touchScrub
      chartRef={chartRef}
      fadeOnChange
    />
  );
}
