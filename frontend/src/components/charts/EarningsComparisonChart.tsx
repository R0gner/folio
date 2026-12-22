import { useMemo } from 'react';
import type { EChartsCoreOption } from 'echarts/core';
import { useTranslation } from 'react-i18next';
import type { DividendsResponse } from '@/api/types';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { formatCompactAxis, formatCurrency, formatShortMonth } from '@/lib/format';
import { EChart } from './EChart';
import { comparedYearColor, getChartThemeTokens, topPinnedTooltipPosition } from './chartTheme';

/** Running total of the gross earnings from January on, one line per year; the newest year stands out. */
export function EarningsComparisonChart({ years, currency, className }: {
  years: DividendsResponse['calendar']['years'];
  currency: string;
  className?: string;
}) {
  const { theme, locale } = usePortfolio();
  const { t } = useTranslation();

  const option = useMemo<EChartsCoreOption>(() => {
    const tokens = getChartThemeTokens(theme);
    const months = Array.from({ length: 12 }, (_, i) => formatShortMonth(i + 1, locale));
    return {
      animationDuration: 250,
      grid: { top: 10, right: 12, bottom: 20, left: 4, containLabel: true },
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
        textStyle: { color: tokens.textColor, fontSize: 12 },
        formatter: (params: unknown) => {
          const month = (Array.isArray(params) ? (params[0] as { dataIndex?: number } | undefined) : undefined)?.dataIndex;
          if (month === undefined) return '';
          const rows = years
            .map((year, i) => ({ year: year.year, value: year.cumulative[month], color: comparedYearColor(i) }))
            .filter((row) => row.value !== null)
            .map(
              (row) =>
                `<div style="display:flex;align-items:center;justify-content:space-between;gap:12px"><span><span style="display:inline-block;width:7px;height:7px;border-radius:99px;background:${row.color};margin-right:5px"></span>${row.year}</span><strong>${formatCurrency(row.value, currency, locale)}</strong></div>`,
            )
            .join('');
          return `<div style="font-variant-numeric:tabular-nums"><div style="font-size:11px;color:${tokens.mutedColor};margin-bottom:2px">${t('dividends.untilMonth', { month: months[month] })}</div>${rows}</div>`;
        },
      },
      xAxis: {
        type: 'category',
        data: months,
        boundaryGap: false,
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { color: tokens.mutedColor, fontSize: 10 },
      },
      yAxis: {
        type: 'value',
        splitLine: { lineStyle: { color: tokens.borderColor, type: 'dashed' } },
        axisLabel: { color: tokens.mutedColor, fontSize: 10, formatter: (val: number) => formatCompactAxis(val, currency, locale) },
      },
      series: years.map((year, i) => ({
        name: String(year.year),
        type: 'line',
        data: year.cumulative,
        // In January the current year is a single point, which has no line to draw.
        showSymbol: year.cumulative.filter((v) => v !== null).length === 1,
        symbolSize: 6,
        z: 10 - i,
        lineStyle: { width: i === 0 ? 3 : 1.5, color: comparedYearColor(i) },
        itemStyle: { color: comparedYearColor(i) },
      })),
    };
  }, [years, currency, theme, locale, t]);

  return <EChart option={option} className={className} ariaLabel={t('dividends.comparison')} touchScrub />;
}
