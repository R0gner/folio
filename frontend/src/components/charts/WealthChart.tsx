import { useMemo, useRef } from 'react';
import type { EChartsCoreOption } from 'echarts/core';
import { useTranslation } from 'react-i18next';
import type { WealthReport } from '@/api/types';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { formatCompactAxis, formatCurrency, formatDate } from '@/lib/format';
import type { WealthSeries } from '@/lib/wealthSeries';
import { EChart } from './EChart';
import { getChartThemeTokens, wealthColor } from './chartTheme';
import { dayChartFrame } from './dayChart';
import type { ECharts } from './echartsCore';

/** Part of the highest value a loss must reach for the axis to get a step below zero. */
const MIN_BELOW_ZERO = 0.05;

/** The chosen series of the wealth report, one line each on a common axis. */
export function WealthChart({ report, shown, className }: { report: WealthReport; shown: readonly WealthSeries[]; className?: string }) {
  const { theme, locale } = usePortfolio();
  const { t } = useTranslation();
  const chartRef = useRef<ECharts | null>(null);

  const option = useMemo<EChartsCoreOption>(() => {
    const tokens = getChartThemeTokens(theme);
    const { currency } = report;
    let lineMax = -Infinity;
    let lineMin = Infinity;
    for (const series of shown) {
      for (const value of report[series]) {
        if (value > lineMax) lineMax = value;
        if (value < lineMin) lineMin = value;
      }
    }
    // A loss of a few euros in the first days would add a whole empty step below zero.
    const barelyNegative = lineMin < 0 && -lineMin < lineMax * MIN_BELOW_ZERO;
    return {
      ...dayChartFrame({
        chartRef,
        dates: report.dates,
        lineMax,
        locale,
        tokens,
        tooltip: (index) => {
          const rows = shown
            .map(
              (series) =>
                `<div style="display:flex;align-items:center;gap:6px;font-size:12px"><span style="flex:none;width:8px;height:8px;border-radius:50%;background:${wealthColor(series, tokens)}"></span><span style="flex:1">${t(`performance.wealth.series.${series}`)}</span><span style="font-weight:600;padding-left:12px">${formatCurrency(report[series][index], currency, locale, { signed: series === 'gain' })}</span></div>`,
            )
            .join('');
          return `<div style="font-variant-numeric:tabular-nums;line-height:1.5;white-space:nowrap">
            <div style="font-size:11px;color:${tokens.mutedColor}">${formatDate(report.dates[index], locale)}</div>
            ${rows}
          </div>`;
        },
      }),
      yAxis: {
        type: 'value',
        scale: true,
        ...(barelyNegative && { min: lineMin }),
        splitLine: { showMinLine: !barelyNegative, lineStyle: { color: tokens.borderColor, type: 'dashed' } },
        axisLabel: { showMinLabel: !barelyNegative, color: tokens.mutedColor, fontSize: 10, formatter: (val: number) => formatCompactAxis(val, currency, locale) },
      },
      series: shown.map((series) => {
        const color = wealthColor(series, tokens);
        return {
          type: 'line',
          data: report[series],
          showSymbol: false,
          sampling: 'lttb',
          lineStyle: { color, ...(series === 'investedCapital' ? { width: 1.5, type: 'dashed' } : { width: 2 }) },
          itemStyle: { color },
        };
      }),
    };
  }, [report, shown, theme, locale, t]);

  return (
    <EChart option={option} className={className} ariaLabel={t('performance.wealth.title')} touchScrub chartRef={chartRef} fadeOnChange />
  );
}
