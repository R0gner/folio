import { useMemo, useRef } from 'react';
import type { EChartsCoreOption } from 'echarts/core';
import { useTranslation } from 'react-i18next';
import type { PerformanceSeriesPoint } from '@/api/types';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { formatCompactAxis, formatCurrency, formatDate } from '@/lib/format';
import { EChart } from './EChart';
import type { ECharts } from './echartsCore';
import { baselineVisualMap, getChartThemeTokens } from './chartTheme';
import { dayChartFrame } from './dayChart';

interface AccountHistoryChartProps {
  kind: 'ACCOUNT' | 'PORTFOLIO';
  series: PerformanceSeriesPoint[];
  currency: string;
  className?: string;
}

/**
 * Balance over time for a cash account (in its own currency, negative balances red) or
 * market value + invested capital over time for a depot.
 */
export function AccountHistoryChart({ kind, series, currency, className }: AccountHistoryChartProps) {
  const { theme, locale } = usePortfolio();
  const { t } = useTranslation();
  const chartRef = useRef<ECharts | null>(null);
  const isAccount = kind === 'ACCOUNT';

  const option = useMemo<EChartsCoreOption>(() => {
    const tokens = getChartThemeTokens(theme);
    const dates = series.map((p) => p.date);
    const values = series.map((p) => p.totalValue);
    const invested = series.map((p) => p.investedCapital);

    const lastVal = values.length > 0 ? values[values.length - 1] : 0;
    const lastInv = invested.length > 0 ? invested[invested.length - 1] : 0;
    const primaryColor = isAccount
      ? lastVal < 0
        ? tokens.negative
        : tokens.accent
      : lastVal >= lastInv
        ? tokens.positive
        : tokens.negative;

    const chartSeries: Record<string, unknown>[] = [
      {
        name: isAccount ? t('accounts.balance') : t('accounts.marketValue'),
        type: 'line',
        data: values,
        showSymbol: false,
        smooth: isAccount ? false : 0.15,
        lineStyle: { width: 2, color: isAccount ? undefined : primaryColor },
        itemStyle: { color: primaryColor },
        areaStyle: { origin: isAccount ? 0 : 'start', opacity: 0.14 },
        z: 3,
      },
    ];

    if (!isAccount) {
      chartSeries.push({
        name: t('overview.invested'),
        type: 'line',
        data: invested,
        showSymbol: false,
        smooth: 0.1,
        lineStyle: { width: 1.5, type: 'dashed', color: tokens.mutedColor },
        itemStyle: { color: tokens.mutedColor },
        z: 2,
      });
    } else if (values.some((v) => v < 0)) {
      chartSeries.push({
        name: '__zero__',
        type: 'line',
        data: dates.map(() => 0),
        silent: true,
        showSymbol: false,
        animation: false,
        tooltip: { show: false },
        lineStyle: { type: 'dashed', color: tokens.borderColor, width: 1 },
        itemStyle: { color: tokens.borderColor },
        z: 2,
      });
    }

    let lineMax = 0;
    for (const v of values) if (v > lineMax) lineMax = v;
    if (!isAccount) {
      for (const v of invested) if (v > lineMax) lineMax = v;
    }

    return {
      ...dayChartFrame({
        chartRef,
        dates,
        lineMax,
        locale,
        tokens,
        tooltip: (index) => {
          const pt = series[index];
          if (!pt) return '';
          const dateLabel = formatDate(pt.date, locale);
          const val = formatCurrency(pt.totalValue, currency, locale);
          if (isAccount) {
            const valColor = pt.totalValue < 0 ? tokens.negative : tokens.accent;
            return `<div style="font-variant-numeric:tabular-nums;line-height:1.3">
              <div style="font-size:11px;color:${tokens.mutedColor}">${dateLabel}</div>
              <div style="font-size:15px;font-weight:700;color:${valColor}">${val}</div>
            </div>`;
          }
          const inv = formatCurrency(pt.investedCapital, currency, locale);
          const valColor = pt.totalValue >= pt.investedCapital ? tokens.positive : tokens.negative;
          return `<div style="font-variant-numeric:tabular-nums;line-height:1.3">
            <div style="font-size:11px;color:${tokens.mutedColor}">${dateLabel}</div>
            <div style="font-size:15px;font-weight:700;color:${valColor}">${val}</div>
            <div style="font-size:11px;color:${tokens.mutedColor}">${t('overview.invested')} ${inv}</div>
          </div>`;
        },
      }),
      // A line at exactly 0 would be half red: it is split at the baseline, and its lower half lies below.
      ...(isAccount && values.some((v) => v < 0) ? { visualMap: baselineVisualMap(0, tokens.accent, tokens.negative) } : {}),
      yAxis: {
        type: 'value',
        scale: !isAccount,
        splitLine: { lineStyle: { color: tokens.borderColor, type: 'dashed' } },
        axisLabel: {
          color: tokens.mutedColor,
          fontSize: 10,
          formatter: (val: number) => formatCompactAxis(val, currency, locale),
        },
      },
      series: chartSeries,
    };
  }, [isAccount, series, currency, theme, locale, t]);

  return (
    <EChart
      option={option}
      className={className}
      ariaLabel={t(isAccount ? 'accounts.balanceHistory' : 'accounts.valueHistory')}
      touchScrub
      chartRef={chartRef}
      fadeOnChange
    />
  );
}
