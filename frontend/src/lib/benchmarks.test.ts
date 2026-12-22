import { expect, test } from 'vitest';
import { assignSlots, endsEarly } from './benchmarks';
import { asIsoDate } from './dates';

test('colours follow the security: removing one leaves the others, a new one takes the gap', () => {
  const three = assignSlots(['a', 'b', 'c']);
  expect(three).toEqual({ a: 0, b: 1, c: 2 });
  const two = assignSlots(['b', 'c'], three);
  expect(two).toEqual({ b: 1, c: 2 });
  expect(assignSlots(['b', 'c', 'd'], two)).toEqual({ b: 1, c: 2, d: 0 });
  expect(assignSlots([], two)).toEqual({});
});

test('a line ends early after more than a few days without quotes', () => {
  const early = (last: string) => endsEarly(asIsoDate(last), asIsoDate('2026-01-06'));
  expect(early('2025-12-30')).toBe(false);
  expect(early('2025-12-27')).toBe(false);
  expect(early('2025-11-30')).toBe(true);
  expect(early('2021-01-04')).toBe(true);
});
