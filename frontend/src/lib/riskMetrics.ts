import type { TFunction } from 'i18next';
import type { RiskReport, RiskSpan } from '@/api/types';
import { formatCurrency, formatDate, formatPercent, formatRatio, type DisplayLocale } from '@/lib/format';

interface RiskContext {
  report: RiskReport;
  locale: DisplayLocale;
  t: TFunction;
}

interface RiskFigure {
  value: string;
  /** What belongs to the value, most important first; empty while the figure is undefined. */
  notes: string[];
}

const percent = (value: number | null, locale: DisplayLocale) => formatPercent(value, locale, { isRatio: true });

const span = (value: RiskSpan | null, { locale, t }: RiskContext): RiskFigure =>
  value === null
    ? { value: '—', notes: [] }
    : {
        value: t('performance.riskNotes.days', { count: value.days }),
        notes: [
          value.open
            ? t('performance.riskNotes.sinceOpen', { from: formatDate(value.from, locale) })
            : `${formatDate(value.from, locale)} – ${formatDate(value.to, locale)}`,
        ],
      };

/** The figures of the risk report: one table for the Performance page and the KPI tile. */
const METRICS = {
  maxDrawdown: ({ report: { figures: f }, locale, t }) => ({
    value: percent(f.maxDrawdown, locale),
    notes:
      f.maxDrawdownLow === null
        ? []
        : [
            `${formatDate(f.maxDrawdownHigh, locale)} – ${formatDate(f.maxDrawdownLow, locale)}`,
            f.maxDrawdownRecovered === null
              ? t('performance.riskNotes.notRecovered')
              : t('performance.riskNotes.recovered', { date: formatDate(f.maxDrawdownRecovered, locale) }),
          ],
  }),
  currentDrawdown: ({ report: { figures: f }, locale, t }) => ({
    value: percent(f.currentDrawdown, locale),
    notes:
      f.lastHigh === null
        ? []
        : [
            t('performance.riskNotes.lastHigh', { date: formatDate(f.lastHigh, locale) }),
            t('performance.riskNotes.returnThen', {
              value: formatPercent(f.lastHighReturn, locale, { isRatio: true, signed: true }),
            }),
          ],
  }),
  longestDrawdown: (c) => span(c.report.figures.longestDrawdown, c),
  longestRecovery: (c) => span(c.report.figures.longestRecovery, c),
  volatility: ({ report: { figures: f }, locale }) => ({
    value: percent(f.volatility, locale),
    notes: f.volatilityAnnualized === null ? [] : [`${percent(f.volatilityAnnualized, locale)} p.a.`],
  }),
  semiVolatility: ({ report: { figures: f }, locale }) => ({ value: percent(f.semiVolatility, locale), notes: [] }),
  sharpeRatio: ({ report: { figures: f }, locale, t }) => ({
    value: formatRatio(f.sharpeRatio, locale),
    notes: [
      t('performance.riskNotes.riskFreeRate', { rate: percent(f.riskFreeRate, locale) }),
      t('performance.riskNotes.riskFreeRateSource'),
    ],
  }),
  highestValue: ({ report: { figures: f, currency }, locale }) => ({
    value: formatCurrency(f.highestValue, currency, locale),
    notes: f.highestValueDate === null ? [] : [formatDate(f.highestValueDate, locale)],
  }),
  belowHighestValue: ({ report: { figures: f, currency }, locale }) => ({
    value: percent(f.belowHighestValue, locale),
    notes:
      f.belowHighestValue === null
        ? []
        : [`${formatCurrency(f.highestValue, currency, locale)} · ${formatDate(f.highestValueDate, locale)}`],
  }),
} satisfies Record<string, (context: RiskContext) => RiskFigure>;

export type RiskMetric = keyof typeof METRICS;

export const RISK_METRICS = Object.keys(METRICS) as RiskMetric[];

export function riskFigure(metric: RiskMetric, context: RiskContext): RiskFigure {
  return METRICS[metric](context);
}
