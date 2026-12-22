import type { TFunction } from 'i18next';
import type { ReportingPeriod, ReportingPeriodType } from '@/api/types';
import { formatDate, type DisplayLocale } from '@/lib/format';

/** Types a user can add; PAST/FUTURE are PP dashboard-only periods. */
export const PERIOD_FORM_TYPES = [
  'LAST_YEARS_MONTHS',
  'LAST_DAYS',
  'LAST_TRADING_DAYS',
  'SINCE',
  'FROM_TO',
  'YEAR',
  'YEAR_TO_DATE',
  'CURRENT_WEEK',
  'CURRENT_MONTH',
  'CURRENT_QUARTER',
  'PREVIOUS_DAY',
  'PREVIOUS_TRADING_DAY',
  'PREVIOUS_WEEK',
  'PREVIOUS_MONTH',
  'PREVIOUS_QUARTER',
  'PREVIOUS_YEAR',
] as const satisfies readonly ReportingPeriodType[];

export type PeriodFormType = (typeof PERIOD_FORM_TYPES)[number];

export interface PeriodDraft {
  type: PeriodFormType;
  /** Null: the field is empty. */
  years: number | null;
  months: number | null;
  days: number | null;
  year: number | null;
  from: string;
  to: string;
}

/** PP's period code (see ReportingPeriod#getCode); the backend validates it. */
const FIXED_CODES: Partial<Record<PeriodFormType, string>> = {
  YEAR_TO_DATE: 'X',
  CURRENT_WEEK: 'W',
  CURRENT_MONTH: 'M',
  CURRENT_QUARTER: 'Q',
  PREVIOUS_DAY: 'P',
  PREVIOUS_TRADING_DAY: 'E',
  PREVIOUS_WEEK: 'A',
  PREVIOUS_MONTH: 'B',
  PREVIOUS_QUARTER: 'C',
  PREVIOUS_YEAR: 'Z',
};

/** Caps of "last N" periods; the backend refuses longer ones. */
export const MAX_PERIOD_YEARS = 100;
export const MAX_PERIOD_DAYS = 36_500;

export function periodCode(d: PeriodDraft): string | null {
  const { years, months, days, year } = { years: d.years ?? 0, months: d.months ?? 0, days: d.days ?? 0, year: d.year ?? 0 };
  switch (d.type) {
    case 'LAST_YEARS_MONTHS':
      return years > 0 || months > 0 ? `L${years}Y${months}` : null;
    case 'LAST_DAYS':
      return days > 0 ? `D${days}` : null;
    case 'LAST_TRADING_DAYS':
      return days > 0 ? `T${days}` : null;
    case 'SINCE':
      return d.from ? `S${d.from}` : null;
    case 'FROM_TO':
      return d.from && d.to && d.from <= d.to ? `F${d.from}_${d.to}` : null;
    case 'YEAR':
      return year > 1900 && year <= 9999 ? `Y${year}` : null;
    default:
      return FIXED_CODES[d.type] ?? null;
  }
}

/** Full label, as in the picker list ("Letzte 1 Jahr 6 Monate", "Seit 01. März 2020"). */
export function periodLabel(p: ReportingPeriod, t: TFunction, locale: DisplayLocale): string {
  const { params } = p;
  switch (p.type) {
    case 'LAST_YEARS_MONTHS': {
      const parts = [
        params.years ? t('periods.years', { count: params.years }) : null,
        params.months ? t('periods.months', { count: params.months }) : null,
      ].filter(Boolean);
      return t('periods.last', { span: parts.join(' ') });
    }
    case 'LAST_DAYS':
      return t('periods.last', { span: t('periods.days', { count: params.days ?? 0 }) });
    case 'LAST_TRADING_DAYS':
      return t('periods.last', { span: t('periods.tradingDays', { count: params.days ?? 0 }) });
    case 'SINCE':
      return t('periods.since', { date: formatDate(params.from, locale) });
    case 'FROM_TO':
      return `${formatDate(params.from, locale)} – ${formatDate(params.to, locale)}`;
    case 'YEAR':
      return String(params.year ?? '');
    default:
      return t(`periods.type.${p.type}`);
  }
}

/** Fits a timeframe pill (~4 characters on phones); the full label goes into aria-label/title. */
export function periodShortLabel(p: ReportingPeriod, t: TFunction): string {
  const { params } = p;
  switch (p.type) {
    case 'LAST_YEARS_MONTHS':
      return `${params.years ? `${params.years}${t('timeframes.yearUnit')}` : ''}${params.months ? `${params.months}${t('timeframes.monthUnit')}` : ''}`;
    case 'LAST_DAYS':
      return `${params.days}${t('timeframes.dayUnit')}`;
    case 'LAST_TRADING_DAYS':
      return `${params.days}${t('timeframes.tradingDayUnit')}`;
    case 'SINCE':
      return t('timeframes.since', { yy: params.from?.slice(2, 4) ?? '' });
    case 'FROM_TO': {
      const from = params.from?.slice(0, 4);
      const to = params.to?.slice(0, 4);
      return from === to ? (from ?? '') : `${from?.slice(2)}–${to?.slice(2)}`;
    }
    case 'YEAR':
      return String(params.year ?? '');
    default:
      return t(`periods.short.${p.type}`);
  }
}

/** Short name of a stored period code: a preset, one of `periods`, else the code itself. */
export function periodCodeLabel(code: string, periods: readonly ReportingPeriod[], t: TFunction): string {
  const custom = periods.find((p) => p.code === code);
  return custom ? periodShortLabel(custom, t) : t(`timeframes.${code}`, { defaultValue: code });
}
