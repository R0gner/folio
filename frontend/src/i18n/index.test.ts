import { expect, test } from 'vitest';
import i18n from '@/i18n';

test('a count in a text has thousands separators, a year has none', () => {
  const en = i18n.getFixedT('en');
  const de = i18n.getFixedT('de');
  expect(en('transactions.count', { count: 21993 })).toBe('21,993 transactions');
  expect(de('transactions.count', { count: 21993 })).toBe('21.993 Buchungen');
  expect(en('transactions.count', { count: 1 })).toBe('1 transaction');
  expect(en('dividends.quarterLabel', { quarter: 1, year: 2026 })).toBe('Q1 2026');
});
