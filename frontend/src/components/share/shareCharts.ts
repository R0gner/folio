import type { EChartsCoreOption } from 'echarts/core';
import type { TFunction } from 'i18next';
import type { IsoDate } from '@/api/types';
import { periodBarXAxis, type Period } from '@/components/charts/barAxis';
import { baselineVisualMap, getChartThemeTokens } from '@/components/charts/chartTheme';
import { timeAxisLabels } from '@/components/charts/timeAxis';
import { areAmountsHidden, formatCompactAxis, type DisplayLocale } from '@/lib/format';
import { SHARE_INNER } from '@/lib/shareImage/layout';
import type { ShareTheme } from '@/lib/shareImage/model';

export const WIDE_CHART = { width: SHARE_INNER, height: 200 };
const GRID = { top: 6, right: 2, bottom: 2, left: 0, containLabel: true };

interface LineChartInput {
  dates: IsoDate[];
  values: readonly (number | null)[];
  /** The curve is green above and red below. */
  baseline: number;
  axis: (value: number) => string;
  /** Dashed second curve, e.g. the invested capital. */
  dashed?: readonly number[];
  /** Curves to compare with; the main one then has the accent colour. */
  compared?: readonly { color: string; values: readonly (number | null)[] }[];
}

/** The app's line chart as it stands in a shared image: nothing to hover, few labels. */
export function shareLineOption({ dates, values, baseline, axis, dashed, compared = [] }: LineChartInput, theme: ShareTheme, locale: DisplayLocale): EChartsCoreOption {
  const tokens = getChartThemeTokens(theme);
  const labels = timeAxisLabels(dates, locale, SHARE_INNER - 40);
  const line = (data: readonly (number | null)[], style: Record<string, unknown>, extra?: Record<string, unknown>) => ({
    type: 'line',
    data,
    showSymbol: values.length === 1,
    smooth: 0.15,
    sampling: 'lttb',
    lineStyle: { width: 2, ...style },
    itemStyle: { color: style.color },
    ...extra,
  });
  const single = compared.length === 0;
  return {
    ...(single ? { visualMap: baselineVisualMap(baseline, tokens.positive, tokens.negative) } : {}),
    grid: GRID,
    xAxis: {
      type: 'category',
      data: dates,
      boundaryGap: false,
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: { color: tokens.mutedColor, fontSize: 11, margin: 10, hideOverlap: true, interval: labels.interval, formatter: labels.formatter },
    },
    yAxis: {
      type: 'value',
      scale: true,
      splitNumber: 4,
      splitLine: { lineStyle: { color: tokens.borderColor } },
      axisLabel: { color: tokens.mutedColor, fontSize: 11, formatter: axis },
    },
    series: [
      line(values, single ? {} : { color: tokens.accent }, { z: 3, ...(single ? { areaStyle: { origin: baseline, opacity: 0.14 } } : {}) }),
      ...compared.map((c) => line(c.values, { color: c.color, width: 1.75 })),
      ...(dashed ? [line(dashed, { color: tokens.mutedColor, width: 1.5, type: 'dashed' })] : []),
    ],
  };
}

interface BarChartInput {
  periods: readonly Period[];
  /** Stacked. */
  series: readonly { color: (theme: ShareTheme) => string; values: readonly number[] }[];
  currency: string;
}

/** Bars per month, quarter or year. Without amounts they only show how the periods compare, so the scale goes. */
export function shareBarOption({ periods, series, currency }: BarChartInput, theme: ShareTheme, locale: DisplayLocale, t: TFunction): EChartsCoreOption {
  const tokens = getChartThemeTokens(theme);
  const hidden = areAmountsHidden(locale);
  return {
    grid: hidden ? { ...GRID, left: 2 } : GRID,
    xAxis: {
      ...periodBarXAxis(periods, { widthPx: SHARE_INNER - 40, tokens, t, locale }),
      axisLine: { show: hidden, lineStyle: { color: tokens.borderColor } },
    },
    yAxis: {
      type: 'value',
      show: !hidden,
      splitNumber: 4,
      splitLine: { lineStyle: { color: tokens.borderColor } },
      axisLabel: { color: tokens.mutedColor, fontSize: 11, formatter: (v: number) => formatCompactAxis(v, currency, locale) },
    },
    series: series.map(({ color, values }, i) => ({
      type: 'bar',
      stack: 'all',
      barMaxWidth: 32,
      data: values,
      itemStyle: { color: color(theme), borderRadius: i === series.length - 1 && values.length < 40 ? [3, 3, 0, 0] : 0 },
    })),
  };
}
