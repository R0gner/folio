import { useMemo } from 'react';
import type { EChartsCoreOption } from 'echarts';
import { useTranslation } from 'react-i18next';
import type { PricePoint } from '@/api/types';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { formatCompactAxis, formatCurrency, formatDate } from '@/lib/format';
import { EChart, getChartThemeTokens, topPinnedTooltipPosition } from './EChart';

interface PriceHistoryChartProps {
  prices: PricePoint[];
  currency: string;
  securityName: string;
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

export function PriceHistoryChart({
  prices,
  currency,
  securityName,
  className,
}: PriceHistoryChartProps) {
  const { theme, locale } = usePortfolio();
  const { t } = useTranslation();

  const option = useMemo<EChartsCoreOption>(() => {
    const tokens = getChartThemeTokens(theme);
    const dates = prices.map((p) => p.date);
    const values = prices.map((p) => p.close);
    const baseline = values.length > 0 ? values[0] : 0;

    const lineColor = buildBaselineGradient(values, baseline, tokens.positive, tokens.negative);
    const areaColor = buildBaselineGradient(
      values,
      baseline,
      tokens.positive,
      tokens.negative,
      0.14,
    );
    const lastVal = values.length > 0 ? values[values.length - 1] : baseline;
    const dotColor = lastVal >= baseline ? tokens.positive : tokens.negative;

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
          const pt = prices[first.dataIndex ?? 0];
          if (!pt) return '';
          const valColor = pt.close >= baseline ? tokens.positive : tokens.negative;
          return `<div style="font-variant-numeric:tabular-nums;line-height:1.3">
            <div style="font-size:11px;color:${tokens.mutedColor}">${formatDate(pt.date, locale)}</div>
            <div style="font-size:15px;font-weight:700;color:${valColor}">${formatCurrency(pt.close, currency, locale)}</div>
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
          formatter: (val: number) => formatCompactAxis(val, currency, locale),
        },
      },
      series: [
        {
          name: securityName,
          type: 'line',
          data: values,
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
      ],
    };
  }, [prices, currency, securityName, theme, locale]);

  return (
    <EChart
      option={option}
      className={className}
      ariaLabel={`${securityName} ${t('instrument.priceHistory')}`}
      touchScrub
    />
  );
}
