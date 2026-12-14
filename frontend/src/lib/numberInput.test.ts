import { describe, expect, test } from 'vitest';
import { formatNumberInput, parseNumber, parseWholeNumber } from './numberInput';

/** Deterministic pseudo-random numbers (mulberry32), so a failure replays with the same seed. */
function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const LOCALES = ['de', 'en'] as const;
const other = (l: string) => (l === 'de' ? 'en' : 'de');
const SEED = 20261214;

function samples(n: number): number[] {
  const next = random(SEED);
  const out = [0, 1, 2.5, 12.345, 999, 1000, 1234.5, 1_000_000, 0.000001, 99_999_999.99];
  for (let i = 0; i < n; i++) {
    const digits = Math.floor(next() * 7);
    const magnitude = 10 ** Math.floor(next() * 10 - 3);
    out.push(Number((next() * magnitude).toFixed(digits)));
  }
  return out.flatMap((v) => [v, -v]).filter((v) => !Object.is(v, -0));
}

const grouped = (n: number, locale: string, digits: number) =>
  new Intl.NumberFormat(locale === 'de' ? 'de-DE' : 'en-US', { useGrouping: true, minimumFractionDigits: digits, maximumFractionDigits: digits }).format(n);

describe('number input (property, seed ' + SEED + ')', () => {
  const values = samples(500);

  test('what a field shows parses back to the same number in the same locale', () => {
    for (const locale of LOCALES) {
      for (const v of values) {
        const text = formatNumberInput(v, locale);
        expect([text, parseNumber(text, locale)]).toEqual([text, Number(v.toFixed(6))]);
      }
    }
  });

  test('a grouped number with a fraction never parses to a different number in the other locale (#472, #473, #476)', () => {
    for (const locale of LOCALES) {
      for (const v of values) {
        if (Math.abs(v) < 1000) continue;
        const text = grouped(v, locale, 2);
        const parsed = parseNumber(text, other(locale));
        expect([text, parsed === null || parsed === Number(v.toFixed(2))]).toEqual([text, true]);
        expect(parseNumber(text, locale)).toBe(Number(v.toFixed(2)));
      }
    }
  });

  test('a number with a decimal mark of the other locale and a fraction is refused or equal', () => {
    for (const locale of LOCALES) {
      for (const v of values) {
        const text = formatNumberInput(v, other(locale), 6);
        const parsed = parseNumber(text, locale);
        // "2,5" in en is refused; "1,234" in en is a legal grouped 1234 and the only ambiguous shape
        const ambiguous = /^-?\d{1,3}[.,]\d{3}$/.test(text);
        if (!ambiguous) expect([text, parsed === null || parsed === Number(v.toFixed(6))]).toEqual([text, true]);
      }
    }
  });

  test('junk is refused', () => {
    for (const locale of LOCALES) {
      for (const bad of ['', ' ', '-', '1,2,3', '1.2.3', 'abc', '1e5', '--1', '1-', '12a']) {
        expect([bad, parseNumber(bad, locale)]).toEqual([bad, null]);
      }
    }
  });
});

test('whole numbers refuse fractions instead of truncating them', () => {
  expect(parseWholeNumber(' 12 ')).toBe(12);
  expect(parseWholeNumber('-3')).toBe(-3);
  for (const bad of ['2,5', '2.5', '12a', '', '1e3', '+-1']) expect([bad, parseWholeNumber(bad)]).toEqual([bad, null]);
});
