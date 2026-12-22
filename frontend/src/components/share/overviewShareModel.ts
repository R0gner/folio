import type { TFunction } from 'i18next';
import type { OverviewResponse, PerformanceSeriesPoint } from '@/api/types';
import type { ChartBenchmark } from '@/components/charts/PerformanceChart';
import type { BenchmarkChip } from '@/components/domain/BenchmarkChips';
import { getChartThemeTokens } from '@/components/charts/chartTheme';
import { sharedNames } from '@/lib/benchmarks';
import { areAmountsHidden, formatCompactAxis, formatDate, formatPercent, formatPercentAxis, percentSign, type DisplayLocale } from '@/lib/format';
import { kpiFigure, type KpiMetric } from '@/lib/kpiMetrics';
import type { ShareFigure, ShareModel, ShareRow } from '@/lib/shareImage/model';
import { WIDE_CHART, shareLineOption } from './shareCharts';

interface OverviewShareInput {
  report: OverviewResponse;
  series: readonly PerformanceSeriesPoint[];
  mode: 'value' | 'percent';
  /** Period, and whether it is only a part of the portfolio. */
  subtitle: string;
  /** `partial`: the main line is only a part of the portfolio. */
  comparison?: { partial: boolean; portfolioColor: string; lines: readonly ChartBenchmark[]; chips: readonly BenchmarkChip[] };
}

/** The overview report carries the maximum drawdown itself, so the image needs no risk report. */
type ShareMetric = KpiMetric | 'maxDrawdown';

const AMOUNTS: readonly ShareMetric[] = ['totalValue', 'absoluteGain'];
const FIGURES: Record<OverviewShareInput['mode'], readonly ShareMetric[]> = {
  value: ['totalValue', 'absoluteGain', 'ttwror', 'irr', 'maxDrawdown'],
  percent: ['ttwror', 'irr', 'maxDrawdown', 'totalValue', 'absoluteGain'],
};

/** The performance chart with the period's key figures. Without amounts the value curve becomes the return. */
export function overviewShareModel({ report, series, mode, subtitle, comparison }: OverviewShareInput, t: TFunction): ShareModel {
  const dates = series.map((p) => p.date);
  const returns = series.map((p) => p.accumulatedReturn);
  const read = (metric: ShareMetric, locale: DisplayLocale) =>
    metric === 'maxDrawdown'
      ? { value: formatPercent(report.kpis.maxDrawdown, locale, { isRatio: true }) }
      : kpiFigure(metric, { report, locale, t });
  const figure = (metric: ShareMetric): ShareFigure => ({
    label: t(`dashboards.kpis.${metric}`),
    amount: AMOUNTS.includes(metric),
    trend: read(metric, 'en').trend,
    text: (locale) => read(metric, locale).value,
  });
  const returnRow = (id: string, name: string, color: string, value: number | null | undefined): ShareRow => ({
    id,
    name,
    color,
    cells: [{ tone: ({ [-1]: 'negative', 0: 'strong', 1: 'positive' } as const)[percentSign(value)], text: (locale) => formatPercent(value, locale, { isRatio: true, signed: true }) }],
  });
  const names = sharedNames(comparison?.chips ?? [], t);
  return {
    title: t('overview.performanceChart'),
    subtitle,
    figures: FIGURES[mode].map(figure),
    chart: {
      ...WIDE_CHART,
      option: (theme, locale) =>
        mode === 'percent' || areAmountsHidden(locale)
          ? shareLineOption({ dates, values: returns, baseline: 0, axis: (v) => formatPercentAxis(v, locale), compared: comparison?.lines }, theme, locale)
          : shareLineOption(
              {
                dates,
                values: series.map((p) => p.totalValue),
                baseline: series[0].totalValue,
                axis: (v) => formatCompactAxis(v, report.currency, locale),
                dashed: series.map((p) => p.investedCapital),
              },
              theme,
              locale,
            ),
    },
    legend:
      mode === 'value' ? [{ label: t('overview.invested'), shape: 'dash', amount: true, color: (theme) => getChartThemeTokens(theme).mutedColor }] : undefined,
    rows: comparison && [
      returnRow('portfolio', t(comparison.partial ? 'share.partOfPortfolio' : 'overview.comparePortfolio'), comparison.portfolioColor, report.kpis.ttwror),
      ...comparison.chips.map((c, i) => ({
        ...returnRow(c.id, names[i], c.color, c.value),
        detail: c.endsOn && { text: (locale: DisplayLocale) => t('overview.compareUntil', { date: formatDate(c.endsOn, locale) }) },
      })),
    ],
  };
}
