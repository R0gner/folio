import { describe, expect, test } from 'vitest';
import type { IsoDate, ReportingPeriod } from '@/api/types';
import { PERIOD_FORM_TYPES, periodCode, periodLabel, periodShortLabel, type PeriodDraft } from '@/lib/reportingPeriods';
import { translator } from '@/lib/testI18n';

const draft = (patch: Partial<PeriodDraft>): PeriodDraft => ({
  type: 'LAST_YEARS_MONTHS',
  years: 0,
  months: 0,
  days: 0,
  year: 0,
  from: '',
  to: '',
  ...patch,
});
const period = (type: ReportingPeriod['type'], params: ReportingPeriod['params']): ReportingPeriod => ({
  code: '',
  type,
  params,
  from: '2024-01-01' as IsoDate,
  to: '2024-12-31' as IsoDate,
});

describe('periodCode (PP ReportingPeriod#getCode)', () => {
  test.each([
    [{ type: 'LAST_YEARS_MONTHS', years: 1, months: 6 }, 'L1Y6'],
    [{ type: 'LAST_YEARS_MONTHS', months: 3 }, 'L0Y3'],
    [{ type: 'LAST_YEARS_MONTHS' }, null],
    [{ type: 'LAST_DAYS', days: 30 }, 'D30'],
    [{ type: 'LAST_DAYS', days: 0 }, null],
    [{ type: 'LAST_TRADING_DAYS', days: 5 }, 'T5'],
    [{ type: 'SINCE', from: '2020-03-01' }, 'S2020-03-01'],
    [{ type: 'SINCE' }, null],
    [{ type: 'FROM_TO', from: '2024-01-01', to: '2024-01-01' }, 'F2024-01-01_2024-01-01'],
    [{ type: 'FROM_TO', from: '2024-02-01', to: '2024-01-31' }, null],
    [{ type: 'FROM_TO', from: '2024-01-01' }, null],
    [{ type: 'YEAR', year: 2024 }, 'Y2024'],
    [{ type: 'YEAR', year: 1900 }, null],
    [{ type: 'YEAR', year: 20245 }, null],
    [{ type: 'YEAR', year: null }, null],
    [{ type: 'LAST_YEARS_MONTHS', years: null, months: 3 }, 'L0Y3'],
    [{ type: 'YEAR_TO_DATE' }, 'X'],
    [{ type: 'PREVIOUS_YEAR' }, 'Z'],
  ] as [Partial<PeriodDraft>, string | null][])('%j -> %s', (patch, code) => {
    expect(periodCode(draft(patch))).toBe(code);
  });
  test('every form type has a code once its fields are filled', () => {
    const filled = { years: 1, days: 1, year: 2024, from: '2024-01-01', to: '2024-02-01' };
    for (const type of PERIOD_FORM_TYPES) expect(periodCode(draft({ type, ...filled })), type).not.toBeNull();
  });
});

describe('periodLabel', () => {
  test('en plurals and dates', async () => {
    const t = await translator('en');
    expect(periodLabel(period('LAST_YEARS_MONTHS', { years: 1, months: 6 }), t, 'en')).toBe('Last 1 year 6 months');
    expect(periodLabel(period('LAST_YEARS_MONTHS', { years: 2 }), t, 'en')).toBe('Last 2 years');
    expect(periodLabel(period('LAST_DAYS', { days: 1 }), t, 'en')).toBe('Last 1 day');
    expect(periodLabel(period('SINCE', { from: '2020-03-01' as IsoDate }), t, 'en')).toBe('Since Mar 1, 2020');
    expect(periodLabel(period('YEAR', { year: 2023 }), t, 'en')).toBe('2023');
    expect(periodLabel(period('PREVIOUS_MONTH', {}), t, 'en')).toBe('Previous month');
  });
  test('de keeps the calendar day of a date-only boundary', async () => {
    const t = await translator('de');
    expect(periodLabel(period('SINCE', { from: '2020-03-01' as IsoDate }), t, 'de')).toBe('Seit 01. März 2020');
    expect(periodLabel(period('FROM_TO', { from: '2024-01-01' as IsoDate, to: '2024-12-31' as IsoDate }), t, 'de')).toBe(
      '01. Jan. 2024 – 31. Dez. 2024',
    );
  });
});

test('periodShortLabel fits a pill', async () => {
  const t = await translator('en');
  expect(periodShortLabel(period('LAST_YEARS_MONTHS', { years: 1, months: 6 }), t)).toBe('1Y6M');
  expect(periodShortLabel(period('LAST_DAYS', { days: 30 }), t)).toBe('30D');
  expect(periodShortLabel(period('SINCE', { from: '2020-03-01' as IsoDate }), t)).toBe('’20+');
  expect(periodShortLabel(period('FROM_TO', { from: '2024-01-01' as IsoDate, to: '2024-06-30' as IsoDate }), t)).toBe('2024');
  expect(periodShortLabel(period('FROM_TO', { from: '2019-01-01' as IsoDate, to: '2024-06-30' as IsoDate }), t)).toBe('19–24');
  expect(periodShortLabel(period('YEAR_TO_DATE', {}), t)).toBe('YTD');
});
