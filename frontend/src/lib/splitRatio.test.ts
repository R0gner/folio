import { describe, expect, test } from 'vitest';
import { splitRatio } from './splitRatio';

describe('splitRatio', () => {
  test('reads new:old with point or comma', () => {
    expect(splitRatio('2:1')).toEqual([2, 1]);
    expect(splitRatio(' 1:10 ')).toEqual([1, 10]);
    expect(splitRatio('2,5:1')).toEqual([2.5, 1]);
  });
  test('refuses zero, equal and malformed ratios', () => {
    for (const bad of ['0:1', '1:0', '1:1', '', '2', '2:1:1', '-2:1', 'a:b']) expect(splitRatio(bad)).toBeNull();
  });
});
