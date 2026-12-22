import type { TFunction } from 'i18next';
import type { RiskFigures, RiskSpan, SecurityRisk } from '@/api/types';
import { formatCurrency, formatDate, formatPercent, formatRatio, type DisplayLocale } from '@/lib/format';

interface SecurityRiskContext {
  figures: SecurityRisk;
  locale: DisplayLocale;
  t: TFunction;
}

interface RiskContext extends SecurityRiskContext {
  figures: RiskFigures;
  currency: string;
}

export interface RiskFigure {
  value: string;
  /** What belongs to the value, most important first; empty while the figure is undefined. */
  notes: string[];
}

const percent = (value: number | null, locale: DisplayLocale) => formatPercent(value, locale, { isRatio: true });

const span = (value: RiskSpan | null, { locale, t }: SecurityRiskContext): RiskFigure =>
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

/** What PP also measures for a single security. */
const SECURITY_METRICS = {
  maxDrawdown: ({ figures: f, locale, t }) => ({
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
  longestDrawdown: (c) => span(c.figures.longestDrawdown, c),
  volatility: ({ figures: f, locale, t }) => ({
    value: percent(f.volatility, locale),
    notes: f.volatilityAnnualized === null ? [] : [t('performance.perYear', { value: percent(f.volatilityAnnualized, locale) })],
  }),
  semiVolatility: ({ figures: f, locale }) => ({ value: percent(f.semiVolatility, locale), notes: [] }),
} satisfies Record<string, (context: SecurityRiskContext) => RiskFigure>;

/** The figures of the risk report: one table for the Performance page and the KPI tile. */
const METRICS = {
  maxDrawdown: SECURITY_METRICS.maxDrawdown,
  currentDrawdown: ({ figures: f, locale, t }) => ({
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
  longestDrawdown: SECURITY_METRICS.longestDrawdown,
  longestRecovery: (c) => span(c.figures.longestRecovery, c),
  volatility: SECURITY_METRICS.volatility,
  semiVolatility: SECURITY_METRICS.semiVolatility,
  sharpeRatio: ({ figures: f, locale, t }) => ({
    value: formatRatio(f.sharpeRatio, locale),
    notes: [t('performance.riskNotes.riskFreeRate', { rate: percent(f.riskFreeRate, locale) })],
  }),
  highestValue: ({ figures: f, currency, locale }) => ({
    value: formatCurrency(f.highestValue, currency, locale),
    notes: f.highestValueDate === null ? [] : [formatDate(f.highestValueDate, locale)],
  }),
  belowHighestValue: ({ figures: f, currency, locale }) => ({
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

type SecurityRiskMetric = keyof typeof SECURITY_METRICS;

export const SECURITY_RISK_METRICS = Object.keys(SECURITY_METRICS) as SecurityRiskMetric[];

export function securityRiskFigure(metric: SecurityRiskMetric, context: SecurityRiskContext): RiskFigure {
  return SECURITY_METRICS[metric](context);
}
