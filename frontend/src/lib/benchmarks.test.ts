import { expect, test } from 'vitest';
import { assignSlots } from './benchmarks';

test('colours follow the security: removing one leaves the others, a new one takes the gap', () => {
  const three = assignSlots(['a', 'b', 'c']);
  expect(three).toEqual({ a: 0, b: 1, c: 2 });
  const two = assignSlots(['b', 'c'], three);
  expect(two).toEqual({ b: 1, c: 2 });
  expect(assignSlots(['b', 'c', 'd'], two)).toEqual({ b: 1, c: 2, d: 0 });
  expect(assignSlots([], two)).toEqual({});
});
