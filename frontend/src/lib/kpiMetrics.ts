import type { TFunction } from 'i18next';
import type { OverviewResponse } from '@/api/types';
import { todayIsoDate } from '@/lib/dates';
import { dayChangeText } from '@/lib/dayChange';
import { formatCurrency, formatDate, formatIrr, formatPercent, percentSign, type DisplayLocale } from '@/lib/format';

type Kpis = OverviewResponse['kpis'];

export interface KpiContext {
  report: OverviewResponse;
  locale: DisplayLocale;
  t: TFunction;
  /** Time of today's newest live quote. */
  quoteTime?: string;
}

export interface KpiFigure {
  value: string;
  subValue?: string;
  trend?: 'positive' | 'negative' | 'neutral';
}

const trendOf = (value: number | null): KpiFigure['trend'] => (!value ? 'neutral' : value > 0 ? 'positive' : 'negative');

const percentTrend = (ratio: number | null): KpiFigure['trend'] => trendOf(percentSign(ratio));

/** An amount in the reporting currency; `trend` signs and colours it. */
const amount =
  (key: keyof Kpis & string, trend = false) =>
  ({ report, locale }: KpiContext): KpiFigure => {
    const value = report.kpis[key] as number;
    return {
      value: formatCurrency(value, report.currency, locale, trend ? { signed: true } : undefined),
      trend: trend ? trendOf(value) : 'neutral',
    };
  };

/** The figures of the overview report: one table for the overview and the KPI tile. */
const METRICS = {
  totalValue: (c) => ({
    ...amount('totalValue')(c),
    subValue:
      dayChangeText(c.report.kpis, c.report.currency, c.locale, c.quoteTime) ??
      c.t('overview.asOf', { date: formatDate(c.report.to, c.locale) }),
  }),
  dayChange: ({ report: { kpis, currency }, locale, quoteTime }) => ({
    // No day with prices yet: there is no change, not a change of zero.
    value: formatCurrency(kpis.dayChangeDate ? kpis.dayChange : null, currency, locale, { signed: true }),
    subValue: kpis.dayChangeDate
      ? `${formatPercent(kpis.dayChangePct, locale, { signed: true, isRatio: true })} · ${(kpis.dayChangeDate === todayIsoDate() && quoteTime) || formatDate(kpis.dayChangeDate, locale)}`
      : undefined,
    trend: trendOf(kpis.dayChangeDate ? kpis.dayChange : null),
  }),
  absoluteGain: (c) => ({
    ...amount('absoluteGain', true)(c),
    // The gain belongs to the period; the invested capital does not (it counts from the first booking on).
    subValue:
      c.report.to < todayIsoDate()
        ? `${formatDate(c.report.from, c.locale)} – ${formatDate(c.report.to, c.locale)}`
        : c.t('overview.since', { date: formatDate(c.report.from, c.locale) }),
  }),
  ttwror: ({ report: { kpis }, locale, t }) => ({
    value: formatPercent(kpis.ttwror, locale, { signed: true, isRatio: true }),
    subValue: kpis.ttwrorAnnualized === null ? undefined : t('performance.perYear', { value: formatIrr(kpis.ttwrorAnnualized, locale) }),
    trend: percentTrend(kpis.ttwror),
  }),
  ttwrorAnnualized: ({ report: { kpis }, locale }) => ({
    value: formatIrr(kpis.ttwrorAnnualized, locale),
    trend: percentTrend(kpis.ttwrorAnnualized),
  }),
  irr: ({ report: { kpis }, locale, t }) => ({
    value: formatIrr(kpis.irr, locale),
    subValue: kpis.maxDrawdown === null ? undefined : t('overview.maxDrawdownOf', { value: formatPercent(kpis.maxDrawdown, locale, { isRatio: true }) }),
    trend: percentTrend(kpis.irr),
  }),
  turnoverRate: ({ report: { kpis }, locale }) => ({ value: formatPercent(kpis.turnoverRate, locale, { isRatio: true }) }),
  cashValue: (c) => ({
    ...amount('cashValue')(c),
    subValue: c.t('overview.dividendsOf', { amount: formatCurrency(c.report.kpis.dividends, c.report.currency, c.locale) }),
  }),
  securitiesValue: amount('securitiesValue'),
  investedCapital: amount('investedCapital'),
  absoluteChange: (c) => ({
    ...amount('absoluteChange', true)(c),
    subValue: c.t('overview.transfersOf', {
      amount: formatCurrency(c.report.kpis.netTransfers, c.report.currency, c.locale, { signed: true }),
    }),
  }),
  netTransfers: ({ report, locale }) => ({
    value: formatCurrency(report.kpis.netTransfers, report.currency, locale, { signed: true }),
  }),
  unrealizedGain: amount('unrealizedGain', true),
  realizedGain: amount('realizedGain', true),
  dividends: amount('dividends'),
  interest: amount('interest'),
  fees: amount('fees'),
  taxes: amount('taxes'),
} satisfies Record<string, (context: KpiContext) => KpiFigure>;

export type KpiMetric = keyof typeof METRICS;

/** In the order the tile's settings offer them. */
export const KPI_METRICS = Object.keys(METRICS) as KpiMetric[];

export function kpiFigure(metric: KpiMetric, context: KpiContext): KpiFigure {
  return METRICS[metric](context);
}
