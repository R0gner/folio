import { useMemo } from 'react';
import type { EChartsCoreOption } from 'echarts/core';
import type { IsoDate, TaxonomyHistorySeries } from '@/api/types';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { escapeHtml, formatCompactAxis, formatCurrency, formatDate, formatPercent, formatPercentAxis } from '@/lib/format';
import { EChart } from './EChart';
import { estimatedAxisWidth, timeAxisLabels } from './timeAxis';
import { CHART_PALETTE, getChartThemeTokens, topPinnedTooltipPosition } from './chartTheme';

export type HistoryUnit = 'value' | 'share';

interface TaxonomyHistoryChartProps {
  dates: IsoDate[];
  categories: TaxonomyHistorySeries[];
  currency: string;
  /** `share`: each category as a part of the total on that date. */
  unit?: HistoryUnit;
  ariaLabel: string;
  className?: string;
  /** Desktop: grow to fill the window (see `EChart` `fillViewport`). */
  fillViewport?: boolean;
}

export function TaxonomyHistoryChart({
  dates,
  categories,
  currency,
  unit = 'value',
  ariaLabel,
  className,
  fillViewport,
}: TaxonomyHistoryChartProps) {
  const { theme, locale } = usePortfolio();

  const option = useMemo<EChartsCoreOption>(() => {
    const tokens = getChartThemeTokens(theme);
    const share = unit === 'share';
    const axisLabels = timeAxisLabels(dates, locale, estimatedAxisWidth());

    const series = categories.map((cat, idx) => {
      const color = cat.color || CHART_PALETTE[idx % CHART_PALETTE.length];
      return {
        name: cat.name,
        type: 'line',
        stack: 'allocation',
        // Negative categories (loans, overdrawn accounts) stack below the zero line with their real values.
        stackStrategy: 'samesign',
        data: share ? cat.weights : cat.values,
        showSymbol: false,
        smooth: 0.15,
        lineStyle: { width: 1.5, color },
        itemStyle: { color },
        areaStyle: { opacity: 0.65, color },
      };
    });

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
        backgroundColor: tokens.tooltipBg,
        borderColor: tokens.tooltipBorder,
        borderWidth: 1,
        textStyle: { color: tokens.textColor, fontSize: 11 },
        formatter: (params: unknown) => {
          const items = (Array.isArray(params) ? params : []) as Array<{
            seriesName?: string;
            value?: number;
            color?: string;
            axisValue?: IsoDate;
          }>;
          if (items.length === 0) return '';
          const dateLabel = formatDate(items[0].axisValue, locale);
          const rows = items
            .filter((it) => (it.value ?? 0) !== 0)
            .slice(0, 6)
            .map(
              (it) =>
                `<div style="display:flex;align-items:center;justify-content:space-between;gap:10px">
                  <span><span style="display:inline-block;width:7px;height:7px;border-radius:99px;background:${it.color ?? '#6366f1'};margin-right:5px"></span>${escapeHtml(it.seriesName ?? '')}</span>
                  <strong>${share ? formatPercent(it.value, locale, { isRatio: true }) : formatCurrency(it.value, currency, locale)}</strong>
                </div>`,
            )
            .join('');
          return `<div style="font-variant-numeric:tabular-nums">
            <div style="color:${tokens.mutedColor};margin-bottom:3px;font-weight:500">${dateLabel}</div>
            ${rows}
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
          interval: axisLabels.interval,
          formatter: axisLabels.formatter,
        },
      },
      yAxis: {
        type: 'value',
        // Without a loan the shares fill the chart up to 100 %; with one the assets exceed it.
        ...(share && { max: ({ max }: { max: number }) => (Math.abs(max - 1) < 0.005 ? 1 : null) }),
        splitLine: { lineStyle: { color: tokens.borderColor, type: 'dashed' } },
        axisLabel: {
          color: tokens.mutedColor,
          fontSize: 10,
          formatter: (val: number) => (share ? formatPercentAxis(val, locale) : formatCompactAxis(val, currency, locale)),
        },
      },
      series,
    };
  }, [dates, categories, currency, unit, theme, locale]);

  return <EChart option={option} className={className} ariaLabel={ariaLabel} touchScrub fillViewport={fillViewport} />;
}
