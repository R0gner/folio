import { describe, expect, test } from 'vitest';
import type { IsoDate } from '@/api/types';
import { shareCountText } from '@/lib/shareCount';
import { monthTint } from '@/lib/monthlyReturns';
import { translator } from '@/lib/testI18n';
import {
  areAmountsHidden,
  displayLocale,
  escapeHtml,
  formatBytes,
  formatCompactAxis,
  formatCurrency,
  formatDate,
  formatDurationDays,
  formatExchangeRate,
  formatIrr,
  formatPercent,
  formatPercentAxis,
  formatPlainNumber,
  formatPrice,
  formatPriceAxis,
  formatShares,
  formatShortMonth,
  formatSignedShares,
  formatTimestamp,
  percentSign,
} from '@/lib/format';

// Intl separates with (narrow) no-break spaces; compare with plain spaces.
const plain = (s: string) => s.replace(/[\u00a0\u202f]/g, ' ');
const d = (s: string) => s as IsoDate;

describe('formatCurrency', () => {
  test.each([
    [-1234.5, 'EUR', 'en', '-€1,234.50'],
    [-1234.5, 'EUR', 'de', '-1.234,50 €'],
    [1234.5, 'JPY', 'en', '¥1,235'],
    [1234.5, 'JPY', 'de', '1.235 ¥'],
    [0.005, 'USD', 'en', '$0.01'],
    [12, '', 'en', '12.00'],
    [12, null, 'de', '12,00'],
  ] as const)('%d %s %s -> %s', (value, currency, locale, expected) => {
    expect(plain(formatCurrency(value, currency, locale))).toBe(expected);
  });
  test('signed shows + for gains and nothing for zero', () => {
    expect(plain(formatCurrency(5, 'EUR', 'de', { signed: true }))).toBe('+5,00 €');
    expect(plain(formatCurrency(-5, 'EUR', 'en', { signed: true }))).toBe('-€5.00');
    expect(plain(formatCurrency(0, 'EUR', 'en', { signed: true }))).toBe('€0.00');
  });
  test('compact and whole', () => {
    expect(formatCurrency(1_234_567, 'USD', 'en', { compact: true })).toBe('$1.2M');
    expect(plain(formatCurrency(1_234_567, 'USD', 'de', { compact: true }))).toBe('1,2 Mio. $');
    expect(plain(formatCurrency(1234.56, 'EUR', 'en', { whole: true }))).toBe('€1,235');
    expect(plain(formatCurrency(1234.56, 'EUR', 'de', { whole: true }))).toBe('1.235 €');
  });
  test('missing values show a dash', () => {
    expect(formatCurrency(null, 'EUR', 'en')).toBe('—');
    expect(formatCurrency(undefined, 'EUR', 'de')).toBe('—');
    expect(formatCurrency(Number.NaN, 'EUR', 'de')).toBe('—');
  });
  test('an unknown currency code falls back instead of throwing', () => {
    expect(formatCurrency(12, 'XXXX', 'de')).toBe('12.00 XXXX');
  });
});

describe('formatPercent / formatIrr', () => {
  test('ratio vs. plain percentage', () => {
    expect(formatPercent(0.125, 'en', { isRatio: true })).toBe('12.50%');
    expect(plain(formatPercent(0.125, 'de', { isRatio: true }))).toBe('12,50 %');
    expect(formatPercent(12.5, 'en')).toBe('12.50%');
    expect(formatPercent(12.5, 'de')).toBe('12,50%');
  });
  test('signed and negative', () => {
    expect(formatPercent(0.001, 'en', { isRatio: true, signed: true })).toBe('+0.10%');
    expect(formatPercent(-0.001, 'en', { isRatio: true, signed: true })).toBe('-0.10%');
    expect(formatPercent(0, 'en', { isRatio: true, signed: true })).toBe('0.00%');
  });
  test('fraction digits', () => {
    expect(formatPercent(0.12345, 'en', { isRatio: true, fractionDigits: 0 })).toBe('12%');
  });
  test('IRR is signed and clamps extreme annualized values', () => {
    expect(formatIrr(0.05, 'en')).toBe('+5.00%');
    expect(plain(formatIrr(-0.05, 'de'))).toBe('-5,00 %');
    expect(formatIrr(100, 'en')).toBe('> +9,999%');
    expect(formatIrr(-100, 'de')).toBe('< -9.999 %');
    expect(formatIrr(99.99, 'en')).toBe('+9,999.00%');
    expect(formatIrr(null, 'en')).toBe('—');
  });
});

test('a value that rounds to zero has no minus sign', () => {
  expect(formatPercent(-0.0004, 'en', { isRatio: true, fractionDigits: 1 })).toBe('0.0%');
  expect(formatPercent(-0.0004, 'en', { isRatio: true, fractionDigits: 1, signed: true })).toBe('0.0%');
  expect(formatPercent(-0.004, 'en', { isRatio: true, fractionDigits: 1 })).toBe('-0.4%');
  expect(formatCurrency(-0.001, 'EUR', 'en')).toBe('€0.00');
  expect(formatShares(-0, 'en')).toBe('0');
});

describe('formatCompactAxis', () => {
  const ticks = (locale: 'en' | 'de', values: number[]) => values.map((v) => plain(formatCompactAxis(v, 'EUR', locale)));
  test('en', () => {
    expect(ticks('en', [0, -1500, 15_500, 16_000, 29_679.5, 0.25, 2_500_000_000])).toEqual([
      '€0', '-€1.5k', '€15.5k', '€16k', '€29,679.5', '€0.25', '€2.5B',
    ]);
  });
  test('de', () => {
    expect(ticks('de', [0, -1500, 15_500, 29_679.5, 2_500_000_000])).toEqual(['0 €', '-1,5k €', '15,5k €', '29.679,5 €', '2,5 Mrd. €']);
  });
  test('neighbouring ticks never collapse to the same label', () => {
    const labels = ticks('en', [15_000, 15_500, 16_000, 16_500]);
    expect(new Set(labels).size).toBe(labels.length);
  });
  test('no currency, missing value', () => {
    expect(formatCompactAxis(1500, null, 'en')).toBe('1.5k');
    expect(plain(formatCompactAxis(92_450, 'EUR', 'de', true))).toBe('92.450 €');
    expect(formatCompactAxis(null, 'EUR', 'en')).toBe('');
  });
});

test('formatPercentAxis uses only the digits a tick needs and never prints -0%', () => {
  expect([0, 0.005, 0.01, -0.0025, 1].map((v) => formatPercentAxis(v, 'en'))).toEqual(['0%', '0.5%', '1%', '-0.25%', '100%']);
  expect(formatPercentAxis(-0, 'en')).toBe('0%');
  expect(plain(formatPercentAxis(0.005, 'de'))).toBe('0,5 %');
});

describe('shares and durations', () => {
  test('shares keep PP precision (8 decimals)', () => {
    expect(formatShares(1.123456789, 'en')).toBe('1.12345679');
    expect(formatShares(1500, 'de')).toBe('1.500');
    expect(formatShares(null, 'de')).toBe('—');
  });
  test('signed shares use a real minus sign', () => {
    expect(formatSignedShares(3, 'en')).toBe('+3');
    expect(formatSignedShares(-2.5, 'de')).toBe('−2,5');
    expect(formatSignedShares(0, 'en')).toBe('0');
  });
  test('durations switch to years at 365 days', () => {
    expect(formatDurationDays(12.4, 'en')).toBe('12 d');
    expect(formatDurationDays(364, 'de')).toBe('364 T.');
    expect(formatDurationDays(365, 'en')).toBe('1.0 y');
    expect(formatDurationDays(730.5, 'de')).toBe('2,0 J.');
    expect(formatDurationDays(undefined, 'en')).toBe('—');
  });
});

describe('formatDate (calendar days are the same day in every time zone)', () => {
  test.each([
    ['2024-02-29', 'en', 'Feb 29, 2024', 'Feb 29, 2024', 'Feb 2024'],
    ['2024-02-29', 'de', '29. Feb. 2024', '29.02.24', 'Feb. 2024'],
    ['2024-01-01', 'en', 'Jan 1, 2024', 'Jan 1, 2024', 'Jan 2024'],
    ['2023-12-31', 'de', '31. Dez. 2023', '31.12.23', 'Dez. 2023'],
    ['2024-03-31', 'de', '31. März 2024', '31.03.24', 'März 2024'],
  ] as const)('%s %s', (iso, locale, medium, short, monthYear) => {
    expect(formatDate(d(iso), locale)).toBe(medium);
    expect(formatDate(d(iso), locale, 'short')).toBe(short);
    expect(formatDate(d(iso), locale, 'monthYear')).toBe(monthYear);
  });
  test('missing or malformed', () => {
    expect(formatDate(null, 'en')).toBe('—');
    expect(formatDate(d('garbage'), 'en')).toBe('garbage');
  });
});

test('formatTimestamp shows an instant in the local zone', () => {
  const iso = '2024-03-31T00:30:00Z';
  const expected = new Intl.DateTimeFormat('de-DE', { dateStyle: 'short', timeStyle: 'short', timeZone: import.meta.env.TZ }).format(
    Date.UTC(2024, 2, 31, 0, 30),
  );
  expect(formatTimestamp(iso, 'de')).toBe(expected);
  expect(formatTimestamp('not a date', 'en')).toBe('not a date');
});

test('formatBytes', () => {
  expect(formatBytes(1023, 'en')).toBe('1023 B');
  expect(formatBytes(1536, 'de')).toBe('1,5 KB');
  expect(formatBytes(1_310_720, 'en')).toBe('1.3 MB');
  expect(formatBytes(-1, 'en')).toBe('—');
  expect(formatBytes(Number.POSITIVE_INFINITY, 'en')).toBe('—');
});

test('formatShortMonth returns localized short month names', () => {
  expect(formatShortMonth(1, 'en')).toBe('Jan');
  expect(formatShortMonth(3, 'de')).toBe('Mär');
  expect(formatShortMonth(12, 'en')).toBe('Dec');
  expect(formatShortMonth(12, 'de')).toBe('Dez');
});

test('escapeHtml neutralizes markup in chart tooltip strings', () => {
  expect(escapeHtml('<script>alert("x")</script> & <b>A\'B</b>')).toBe(
    '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &lt;b&gt;A&#39;B&lt;/b&gt;',
  );
});

describe('prices per share and plain numbers', () => {
  test('a price keeps up to four decimals, a preview two', () => {
    expect(plain(formatPrice(1234.56789, 'EUR', 'de'))).toBe('1.234,5679 €');
    expect(formatPrice(1234.56789, 'EUR', 'en', 2)).toBe('€1,234.57');
    expect(formatPrice(0.0001, 'EUR', 'en')).toBe('€0.0001');
  });
  test('an exchange rate keeps the decimals a booking is recalculated with', () => {
    expect(formatExchangeRate(0.9015, 'de')).toBe('0,9015');
    expect(formatExchangeRate(0.00612345, 'en')).toBe('0.00612345');
    expect(formatExchangeRate(1.2, 'en')).toBe('1.20');
  });
  test('price axis ticks read like amount ticks', () => {
    expect(plain(formatPriceAxis(15_500, 'EUR', 'de'))).toBe('15,5k €');
    expect(formatPriceAxis(0.5, 'USD', 'en')).toBe('$0.5');
  });
  test('plain numbers are grouped with at most two decimals', () => {
    expect(formatPlainNumber(1000.505, 'de')).toBe('1.000,51');
    expect(formatPlainNumber(-1000.5, 'en')).toBe('-1,000.5');
  });
});

describe('hidden amounts (privacy mode)', () => {
  const values = [0.004, 1, 9.99, 1234.5, 1_234_567.891, -0.5, -1234.5];
  const formatters = {
    currency: (v: number, l: 'de-x-private' | 'en-x-private') => formatCurrency(v, 'EUR', l),
    signed: (v: number, l: 'de-x-private' | 'en-x-private') => formatCurrency(v, 'JPY', l, { signed: true }),
    compact: (v: number, l: 'de-x-private' | 'en-x-private') => formatCurrency(v, 'USD', l, { compact: true }),
    axis: (v: number, l: 'de-x-private' | 'en-x-private') => formatCompactAxis(v, 'EUR', l),
    shares: (v: number, l: 'de-x-private' | 'en-x-private') => formatShares(v, l),
    signedShares: (v: number, l: 'de-x-private' | 'en-x-private') => formatSignedShares(v, l),
    plain: (v: number, l: 'de-x-private' | 'en-x-private') => formatPlainNumber(v, l),
  };
  test.each(Object.entries(formatters))('%s shows neither digits nor size', (_, format) => {
    for (const locale of ['de-x-private', 'en-x-private'] as const) {
      for (const v of values) {
        expect(format(v, locale)).toBe(format(v * 10, locale));
        expect(format(v, locale)).not.toMatch(/\d/);
      }
    }
  });
  test('the sign of a gain or loss stays, and a missing value stays a dash', () => {
    expect(formatCurrency(5, 'EUR', 'de-x-private', { signed: true })).toBe('+•••');
    expect(formatCurrency(-5, 'EUR', 'en-x-private')).toBe('-•••');
    expect(formatCurrency(null, 'EUR', 'de-x-private')).toBe('—');
  });
  test('prices, percentages and dates read as in the plain language', () => {
    expect(formatPrice(12.5, 'EUR', 'de-x-private')).toBe(formatPrice(12.5, 'EUR', 'de'));
    expect(formatPriceAxis(12.5, 'EUR', 'de-x-private')).toBe(formatPriceAxis(12.5, 'EUR', 'de'));
    expect(formatPercent(0.125, 'de-x-private', { isRatio: true })).toBe(formatPercent(0.125, 'de', { isRatio: true }));
    expect(formatIrr(150, 'de-x-private')).toBe(formatIrr(150, 'de'));
    expect(formatDate(d('2025-03-01'), 'de-x-private')).toBe(formatDate(d('2025-03-01'), 'de'));
  });
  test('one share reads like many', async () => {
    const t = await translator('en');
    expect(shareCountText(1, t, 'en')).toBe('1 Share');
    expect(shareCountText(1, t, 'en-x-private')).toBe(shareCountText(10, t, 'en-x-private'));
  });
  test('the display locale carries language and mode', () => {
    expect(displayLocale('de', false)).toBe('de');
    expect(areAmountsHidden(displayLocale('de', true))).toBe(true);
    expect(areAmountsHidden('en')).toBe(false);
  });
});

test('gives a percentage that reads as zero no sign', () => {
  expect([0.00004, -0.00004, 0, null].map((v) => percentSign(v))).toEqual([0, 0, 0, 0]);
  expect([0.0001, -0.0001].map((v) => percentSign(v))).toEqual([1, -1]);
  expect([0.0004, -0.0004, 0.0006].map((v) => percentSign(v, 1))).toEqual([0, 0, 1]);
  expect([monthTint(-0.0004), monthTint(-0.0006)?.tone]).toEqual([null, 'negative']);
});
