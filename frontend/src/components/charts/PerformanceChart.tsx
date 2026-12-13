import { useMemo, useRef } from 'react';
import type { EChartsCoreOption } from 'echarts/core';
import { useTranslation } from 'react-i18next';
import type { IsoDate, PerformanceCashflow, PerformanceSeriesPoint } from '@/api/types';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { formatCompactAxis, formatCurrency, formatDate, formatPercent, formatPercentAxis } from '@/lib/format';
import { EChart } from './EChart';
import type { ECharts } from './echartsCore';
import { getChartThemeTokens, topPinnedTooltipPosition } from './chartTheme';
import { createEventSnap } from './eventSnap';

interface PerformanceChartProps {
  series: PerformanceSeriesPoint[];
  cashflows?: PerformanceCashflow[];
  mode: 'percent' | 'value';
  currency: string;
  className?: string;
}

function buildBaselineGradient(
  data: (number | null)[],
  baseline: number,
  positiveColor: string,
  negativeColor: string,
  areaOpacity?: number,
): string | Record<string, unknown> {
  // A null point (no return on that day) is a gap in the line, not a value.
  const values = data.filter((v): v is number => v !== null);
  if (values.length === 0) return positiveColor;
  let min = values[0];
  let max = values[0];
  for (const v of values) {
    if (v < min) min = v;
    if (v > max) max = v;
  }
  const hasAbove = max >= baseline;
  const hasBelow = min < baseline;
  const pos = areaOpacity !== undefined ? `${positiveColor}${Math.round(areaOpacity * 255).toString(16).padStart(2, '0')}` : positiveColor;
  const neg = areaOpacity !== undefined ? `${negativeColor}${Math.round(areaOpacity * 255).toString(16).padStart(2, '0')}` : negativeColor;

  if (!hasBelow) return pos;
  if (!hasAbove) return neg;

  const span = max - min;
  if (span <= 0) return pos;
  const stop = Math.max(0.001, Math.min(0.999, (max - baseline) / span));

  return {
    type: 'linear',
    x: 0,
    y: 0,
    x2: 0,
    y2: 1,
    colorStops: [
      { offset: 0, color: pos },
      { offset: stop, color: pos },
      { offset: stop, color: neg },
      { offset: 1, color: neg },
    ],
  };
}

export function PerformanceChart({
  series,
  cashflows,
  mode,
  currency,
  className,
}: PerformanceChartProps) {
  const { theme, locale } = usePortfolio();
  const { t } = useTranslation();
  const chartRef = useRef<ECharts | null>(null);

  const { option, snapX } = useMemo(() => {
    const tokens = getChartThemeTokens(theme);
    const dates = series.map((p) => p.date);
    const primaryData =
      mode === 'percent'
        ? series.map((p) => p.accumulatedReturn)
        : series.map((p) => p.totalValue);

    const baseline =
      mode === 'percent' ? 0 : series.length > 0 ? series[0].totalValue : 0;

    const lineColor = buildBaselineGradient(
      primaryData,
      baseline,
      tokens.positive,
      tokens.negative,
    );
    const areaColor = buildBaselineGradient(
      primaryData,
      baseline,
      tokens.positive,
      tokens.negative,
      0.14,
    );
    const lastVal = (primaryData.length > 0 ? primaryData[primaryData.length - 1] : null) ?? baseline;
    const dotColor = lastVal >= baseline ? tokens.positive : tokens.negative;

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

    // Bookings closer than a pixel are one spot; the pointer snaps onto spots near it.
    const snap = createEventSnap(chartRef, dates.length, [...cashflowsAt.keys()].sort((a, b) => a - b));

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
        lineStyle: { width: 2, color: lineColor },
        itemStyle: { color: dotColor },
        areaStyle: { origin: baseline, color: areaColor },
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
          // Thousands of days on a phone are a fraction of a pixel each; keep every bar visible.
          barMinWidth: 3,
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

    const option: EChartsCoreOption = {
      animationDuration: 250,
      grid: { top: 10, right: 24, bottom: 24, left: 10, containLabel: true },
      tooltip: {
        trigger: 'axis',
        triggerOn: 'mousemove',
        confine: true,
        position: topPinnedTooltipPosition,
        extraCssText:
          'z-index: 10; pointer-events: none; padding: 6px 10px; border-radius: 8px; box-shadow: 0 4px 16px rgba(0,0,0,0.22); max-width: 280px;',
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
          if (mode === 'percent') {
            const ret = formatPercent(pt.accumulatedReturn, locale, { signed: true, isRatio: true });
            const val = formatCurrency(pt.totalValue, currency, locale);
            return `<div style="font-variant-numeric:tabular-nums;line-height:1.3">
              <div style="font-size:11px;color:${tokens.mutedColor}">${dateLabel}</div>
              <div style="font-size:15px;font-weight:700;color:${valColor}">${ret}</div>
              <div style="font-size:11px;color:${tokens.mutedColor}">${val}</div>
            </div>`;
          }
          const val = formatCurrency(pt.totalValue, currency, locale);
          const inv = formatCurrency(pt.investedCapital, currency, locale);

          // Always two lines, empty ones kept, so the tooltip keeps its size while scrubbing.
          let cashflowHtml = '';
          if (hasCashflowBars) {
            const spot = snap.clusterAt(idx);
            const sums = { in: { count: 0, amount: 0 }, out: { count: 0, amount: 0 } };
            if (spot) {
              for (let i = spot.from; i <= spot.to; i++) {
                for (const cf of cashflowsAt.get(i) ?? []) {
                  const amounts = cf.items && cf.items.length > 0 ? cf.items.map((item) => item.amount) : [cf.netAmount];
                  for (const amount of amounts) {
                    if (amount === 0) continue;
                    const side = amount > 0 ? sums.in : sums.out;
                    side.count++;
                    side.amount += amount;
                  }
                }
              }
            }
            const row = (label: string, amount: string) =>
              `<div style="display:flex;justify-content:space-between;gap:12px;font-size:11px;color:${tokens.mutedColor};white-space:nowrap">${label}<span>${amount}</span></div>`;
            const line = (side: { count: number; amount: number }, key: string) =>
              side.count > 0
                ? row(t(key, { count: side.count }), formatCurrency(side.amount, currency, locale, { signed: true }))
                : row('&nbsp;', '');
            const empty = sums.in.count === 0 && sums.out.count === 0;
            cashflowHtml = `<div style="border-top:1px solid ${tokens.borderColor};margin-top:4px;padding-top:4px;visibility:${empty ? 'hidden' : 'visible'}">${
              sums.in.count === 0 && sums.out.count > 0
                ? line(sums.out, 'overview.cashflowOut') + line(sums.in, 'overview.cashflowIn')
                : line(sums.in, 'overview.cashflowIn') + line(sums.out, 'overview.cashflowOut')
            }</div>`;
          }

          return `<div style="font-variant-numeric:tabular-nums;line-height:1.3">
            <div style="font-size:11px;color:${tokens.mutedColor}">${dateLabel}</div>
            <div style="font-size:15px;font-weight:700;color:${valColor}">${val}</div>
            <div style="font-size:11px;color:${tokens.mutedColor}">${t('overview.investedShort')} ${inv}</div>
            ${cashflowHtml}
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
          alignMinLabel: 'left',
          alignMaxLabel: 'right',
          formatter: (val: IsoDate) => formatDate(val, locale, 'short'),
        },
      },
      yAxis: yAxes,
      series: chartSeries,
    };
    return { option, snapX: hasCashflowBars ? snap.snapX : undefined };
  }, [series, cashflows, mode, currency, theme, locale, t]);

  return (
    <EChart
      option={option}
      className={className}
      ariaLabel={t('overview.performanceChart')}
      touchScrub
      chartRef={chartRef}
      snapX={snapX}
    />
  );
}
