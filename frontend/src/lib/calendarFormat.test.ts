import { describe, expect, test } from 'vitest';
import { CALENDAR_ROOM, calendarAmountFormat, formatCalendarAmount } from '@/lib/calendarFormat';

const plain = (text: string) => text.replace(/\s/g, ' ');
const show = (cell: keyof typeof CALENDAR_ROOM, values: number[], locale: 'en' | 'de' = 'de', currency = 'EUR') => {
  const format = calendarAmountFormat(cell, values, currency, locale);
  return values.map((v) => plain(formatCalendarAmount(v, format, locale)));
};

describe('payment calendar amounts', () => {
  test('a month keeps its cents while no month reaches 100', () => {
    expect(show('month', [])).toEqual([]);
    expect(show('month', [0.08, 0.11, 1.5, -99.99])).toEqual(['0,08 €', '0,11 €', '1,50 €', '-99,99 €']);
  });

  test('from 100 on in whole units, and a cent amount never reads 0', () => {
    expect(show('month', [0.08, 0.7, -0.08, 0, 1.5, 100])).toEqual(['<1 €', '<1 €', '>-1 €', '0 €', '2 €', '100 €']);
    expect(show('month', [0.08, 12345], 'en')).toEqual(['<€1', '€12,345']);
  });

  test('shortened as soon as one amount does not fit its column', () => {
    expect(show('month', [0.08, 850, 123_456])).toEqual(['<1 €', '850 €', '123k €']);
    expect(show('month', [1_234_567, 12_345_678, 382_409_258.74])).toEqual(['1,2M €', '12,3M €', '382M €']);
    expect(show('month', [-1_234_567], 'en')).toEqual(['-€1.2M']);
    expect(show('month', [999_999, 99_960_000])).toEqual(['1M €', '100M €']);
  });

  test('months leave out a currency code, totals name it', () => {
    expect(show('month', [0.08, 99.99], 'de', 'CHF')).toEqual(['0,08', '99,99']);
    expect(show('month', [0.08, 1514], 'de', 'CHF')).toEqual(['<1', '1.514']);
    expect(show('month', [382_409_258.74], 'de', 'CHF')).toEqual(['382M']);
    expect(show('total', [1234.56], 'de', 'CHF')).toEqual(['1.235 CHF']);
    expect(show('total', [793_563_328.77], 'en', 'CHF')).toEqual(['CHF 794M']);
  });

  test('totals and the phone keep more digits', () => {
    expect(show('total', [12_345.67])).toEqual(['12.345,67 €']);
    expect(show('total', [123_456.78])).toEqual(['123.457 €']);
    expect(show('total', [793_563_328.77])).toEqual(['794M €']);
    expect(show('phone', [1_234_567.89])).toEqual(['1.234.567,89 €']);
    expect(show('phone', [382_409_258.74])).toEqual(['382.409.259 €']);
  });

  test('hidden amounts stay hidden in every style', () => {
    for (const style of ['exact', 'whole', 'compact', 'compactWhole'] as const) {
      expect([0.08, 12_345_678].map((v) => formatCalendarAmount(v, { style, currency: 'EUR' }, 'de-x-private'))).toEqual(['•••', '•••']);
    }
  });
});
