import { useMemo } from 'react';
import type { EChartsCoreOption } from 'echarts';
import { useTranslation } from 'react-i18next';
import type { PerformanceSeriesPoint } from '@/api/types';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { formatCompactAxis, formatCurrency, formatDate, formatPercent } from '@/lib/format';
import { EChart, getChartThemeTokens, topPinnedTooltipPosition } from './EChart';

interface PerformanceChartProps {
  series: PerformanceSeriesPoint[];
  mode: 'percent' | 'value';
  currency: string;
  className?: string;
}

function buildBaselineGradient(
  values: number[],
  baseline: number,
  positiveColor: string,
  negativeColor: string,
  areaOpacity?: number,
): string | Record<string, unknown> {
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
  mode,
  currency,
  className,
}: PerformanceChartProps) {
  const { theme, locale } = usePortfolio();
  const { t } = useTranslation();

  const option = useMemo<EChartsCoreOption>(() => {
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
    const lastVal = primaryData.length > 0 ? primaryData[primaryData.length - 1] : baseline;
    const dotColor = lastVal >= baseline ? tokens.positive : tokens.negative;

    const investedData = series.map((p) => p.investedCapital);

    const chartSeries: Record<string, unknown>[] = [
      {
        name:
          mode === 'percent'
            ? t('overview.performanceModePercent')
            : t('overview.totalValue'),
        type: 'line',
        data: primaryData,
        showSymbol: false,
        smooth: 0.15,
        lineStyle: { width: 2, color: lineColor },
        itemStyle: { color: dotColor },
        areaStyle: { origin: baseline, color: areaColor },
      },
      {
        name: '__baseline__',
        type: 'line',
        data: dates.map(() => baseline),
        silent: true,
        showSymbol: false,
        animation: false,
        tooltip: { show: false },
        lineStyle: { type: 'dashed', color: tokens.borderColor, width: 1 },
        itemStyle: { color: tokens.borderColor },
        z: 1,
      },
    ];

    if (mode === 'value') {
      chartSeries.push({
        name: t('overview.invested'),
        type: 'line',
        data: investedData,
        showSymbol: false,
        smooth: 0.1,
        lineStyle: { width: 1.5, type: 'dashed', color: tokens.mutedColor },
        itemStyle: { color: tokens.mutedColor },
      });
    }

    return {
      animationDuration: 250,
      grid: { top: 10, right: 8, bottom: 20, left: 4, containLabel: true },
      tooltip: {
        trigger: 'axis',
        triggerOn: 'mousemove',
        confine: true,
        position: topPinnedTooltipPosition,
        extraCssText:
          'z-index: 10; pointer-events: none; padding: 6px 10px; border-radius: 8px; box-shadow: 0 4px 16px rgba(0,0,0,0.22);',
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
          const primaryVal = mode === 'percent' ? pt.accumulatedReturn : pt.totalValue;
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
          formatter: (val: string) => formatDate(val, locale, 'short'),
        },
      },
      yAxis: {
        type: 'value',
        scale: true,
        splitLine: { lineStyle: { color: tokens.borderColor, type: 'dashed' } },
        axisLabel: {
          color: tokens.mutedColor,
          fontSize: 10,
          formatter: (val: number) =>
            mode === 'percent'
              ? formatPercent(val, locale, { isRatio: true, fractionDigits: 0 })
              : formatCompactAxis(val, currency, locale),
        },
      },
      series: chartSeries,
    };
  }, [series, mode, currency, theme, locale, t]);

  return (
    <EChart
      option={option}
      className={className}
      ariaLabel={t('overview.performanceChart')}
      touchScrub
    />
  );
}
