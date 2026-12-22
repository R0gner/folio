import { expect, it } from 'vitest';
import { hasPerformance } from './performance';

it('draws a curve only when some day has a value or invested capital', () => {
  const zero = { totalValue: 0, investedCapital: 0 };
  expect(hasPerformance([])).toBe(false);
  expect(hasPerformance([zero, zero])).toBe(false);
  expect(hasPerformance([zero, { totalValue: 0, investedCapital: 100 }])).toBe(true);
  expect(hasPerformance([{ totalValue: -5, investedCapital: 0 }, zero])).toBe(true);
});
