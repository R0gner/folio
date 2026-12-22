import { describe, expect, test } from 'vitest';
import { shouldUseWholeCalendarAmounts } from '@/lib/calendarFormat';

describe('shouldUseWholeCalendarAmounts', () => {
  test('uses decimals when empty or all absolute values are below 100', () => {
    expect(shouldUseWholeCalendarAmounts([])).toBe(false);
    expect(shouldUseWholeCalendarAmounts([0, 1.5, 4.5, 26.1, 99.99, -99.99])).toBe(false);
  });

  test('uses whole amounts once any cell or total reaches 100 in absolute value', () => {
    expect(shouldUseWholeCalendarAmounts([1.5, 100])).toBe(true);
    expect(shouldUseWholeCalendarAmounts([0, -100])).toBe(true);
    expect(shouldUseWholeCalendarAmounts([12.34, 240.5])).toBe(true);
  });
});
