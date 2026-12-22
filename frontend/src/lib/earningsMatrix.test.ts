import { expect, test } from 'vitest';
import type { DividendsResponse } from '@/api/types';
import { earningsMatrix } from '@/lib/earningsMatrix';

const months = (values: Record<number, number>) => Array.from({ length: 12 }, (_, i) => values[i + 1] ?? null);
const cells = (gross: Record<number, number>, interest: Record<number, number> = {}) =>
  Array.from({ length: 12 }, (_, i) => ({ month: i + 1, gross: gross[i + 1] ?? 0, interest: interest[i + 1] ?? 0, paymentsCount: gross[i + 1] ? 1 : 0 }));

const data = {
  totalInterest: 5,
  byYear: [{ year: 2024, interest: 0 }, { year: 2025, interest: 5 }],
  calendar: {
    grandGross: 65,
    years: [
      { year: 2025, gross: 45, paymentsCount: 3, months: cells({ 3: 40, 6: 5 }, { 6: 5 }) },
      { year: 2024, gross: 20, paymentsCount: 1, months: cells({ 3: 20 }) },
    ],
  },
  bySecurity: [
    { securityUuid: 'a', name: 'A', totalAmount: 50, years: [{ year: 2025, gross: 30, months: months({ 3: 30 }) }, { year: 2024, gross: 20, months: months({ 3: 20 }) }] },
    { securityUuid: 'b', name: 'B', totalAmount: 10, years: [{ year: 2025, gross: 10, months: months({ 3: 10 }) }] },
  ],
} as unknown as DividendsResponse;

test('by year: newest first, with interest and the total of all earnings below', () => {
  const matrix = earningsMatrix(data, 'years');
  expect(matrix.columns).toEqual([2025, 2024]);
  expect(matrix.securities.map((r) => [r.id, r.cells, r.total])).toEqual([['a', [30, 20], 50], ['b', [10, null], 10]]);
  expect(matrix.summary.map((r) => [r.id, r.cells, r.total])).toEqual([['interest', [5, null], 5], ['total', [45, 20], 65]]);
});

test('by month: only securities that paid in the year, no interest row without interest', () => {
  const matrix = earningsMatrix(data, 2024);
  expect(matrix.columns).toHaveLength(12);
  expect(matrix.securities.map((r) => [r.id, r.cells[2], r.total])).toEqual([['a', 20, 20]]);
  expect(matrix.summary.map((r) => [r.id, r.cells[2], r.total])).toEqual([['total', 20, 20]]);
});

test('by year without earnings: no rows at all, not a total of nothing', () => {
  const none = { totalInterest: 0, byYear: [], calendar: { grandGross: 0, years: [] }, bySecurity: [] } as unknown as DividendsResponse;
  expect(earningsMatrix(none, 'years')).toEqual({ columns: [], securities: [], summary: [] });
});
