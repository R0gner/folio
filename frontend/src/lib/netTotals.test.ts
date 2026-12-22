import { expect, it } from 'vitest';
import { netTotals } from './netTotals';

it('adds the rows shown, each currency on its own', () => {
  const totals = netTotals([
    { amount: 132.5, currency: 'EUR' },
    { amount: 10, currency: 'USD' },
    { amount: 132.5, currency: 'EUR' },
  ]);
  expect(totals).toEqual([{ amount: 265, currency: 'EUR' }, { amount: 10, currency: 'USD' }]);
  expect(netTotals([])).toEqual([]);
});
