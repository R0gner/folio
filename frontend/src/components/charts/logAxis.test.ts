import { describe, expect, it } from 'vitest';
import { logAxis } from './logAxis';

describe('logAxis', () => {
  it('labels a narrow range with evenly spaced round values', () => {
    expect(logAxis([102, 97, 118])?.ticks).toEqual([100, 105, 110, 115]);
    expect(logAxis([0.21, 0.42])?.ticks).toEqual([0.25, 0.3, 0.35, 0.4]);
    expect(logAxis([1210, 2240])?.ticks).toEqual([1250, 1500, 1750, 2000, 2250]);
  });

  it('labels a wide range with 1, 2, 5 per power of ten and thins out very wide ones', () => {
    expect(logAxis([3, 260])?.ticks).toEqual([5, 10, 20, 50, 100, 200]);
    expect(logAxis([0.001, 90_000])?.ticks).toEqual([0.01, 1, 100, 10_000]);
  });

  it('covers all values and ignores gaps, zero and negative ones', () => {
    const axis = logAxis([null, 0, -4, 10, 20]);
    expect(axis?.min).toBeGreaterThan(9);
    expect(axis?.min).toBeLessThan(10);
    expect(axis?.max).toBeGreaterThan(20);
  });

  it('has a range around a single value and none without a positive one', () => {
    const axis = logAxis([50]);
    expect(axis && axis.min < 50 && axis.max > 50 && axis.ticks.length > 0).toBe(true);
    expect(logAxis([0, null, -1])).toBeNull();
  });
});
