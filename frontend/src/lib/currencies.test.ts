import { expect, test } from 'vitest';
import { currencyOptions } from '@/lib/currencies';

test('codes in use come first, no duplicates', () => {
  const list = currencyOptions(['USD', 'EUR']);
  expect(list.slice(0, 3)).toEqual(['USD', 'EUR', 'CHF']);
  expect(new Set(list).size).toBe(list.length);
});

test('offers the minor units shares are quoted in, so pence are never entered as pounds', () => {
  expect(currencyOptions([])).toEqual(expect.arrayContaining(['GBX', 'ILA', 'ZAC']));
});
