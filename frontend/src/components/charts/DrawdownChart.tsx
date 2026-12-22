import { useMemo, useRef } from 'react';
import type { EChartsCoreOption } from 'echarts/core';
import { useTranslation } from 'react-i18next';
import type { DrawdownPoint } from '@/api/types';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { formatDate, formatPercent, formatPercentAxis } from '@/lib/format';
import { EChart } from './EChart';
import { getChartThemeTokens } from './chartTheme';
import { dayChartFrame } from './dayChart';
import type { ECharts } from './echartsCore';

/** Distance to the last high per day: an area hanging below zero. */
export function DrawdownChart({ series, className }: { series: DrawdownPoint[]; className?: string }) {
  const { theme, locale } = usePortfolio();
  const { t } = useTranslation();
  const chartRef = useRef<ECharts | null>(null);

  const option = useMemo<EChartsCoreOption>(() => {
    const tokens = getChartThemeTokens(theme);
    return {
      ...dayChartFrame({
        chartRef,
        dates: series.map((p) => p.date),
        lineMax: 0,
        locale,
        tokens,
        tooltip: (index) => {
          const point = series[index];
          if (!point) return '';
          return `<div style="font-variant-numeric:tabular-nums;line-height:1.3">
            <div style="font-size:11px;color:${tokens.mutedColor}">${formatDate(point.date, locale)}</div>
            <div style="font-size:15px;font-weight:700;color:${point.drawdown < 0 ? tokens.negative : tokens.textColor}">${formatPercent(point.drawdown, locale, { isRatio: true })}</div>
          </div>`;
        },
      }),
      yAxis: {
        type: 'value',
        max: 0,
        // Without any loss there is no range to scale to.
        ...(series.some((p) => p.drawdown < 0) ? {} : { min: -0.01 }),
        splitLine: { lineStyle: { color: tokens.borderColor, type: 'dashed' } },
        axisLabel: {
          color: tokens.mutedColor,
          fontSize: 10,
          formatter: (val: number) => formatPercentAxis(val, locale),
        },
      },
      series: [
        {
          type: 'line',
          data: series.map((p) => p.drawdown),
          showSymbol: false,
          lineStyle: { width: 2 },
          itemStyle: { color: tokens.negative },
          areaStyle: { origin: 0, opacity: 0.14 },
        },
      ],
    };
  }, [series, theme, locale]);

  return (
    <EChart option={option} className={className} ariaLabel={t('performance.drawdownChart')} touchScrub chartRef={chartRef} fadeOnChange />
  );
}
