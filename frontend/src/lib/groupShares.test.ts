import { describe, expect, it } from 'vitest';
import { groupElements, parseShare } from './groupShares';

describe('ownership shares of a group', () => {
  it('takes 0.01 to 100 percent with two decimals in the format of the language', () => {
    expect(parseShare('33,33', 'de')).toBe(33.33);
    expect(parseShare('33.33', 'en')).toBe(33.33);
    expect(parseShare('100', 'de')).toBe(100);
    expect(parseShare('0.01', 'en')).toBe(0.01);
    for (const text of ['', '0', '0.001', '33.333', '100.01', '-5', 'half', '33,33']) expect(parseShare(text, 'en')).toBeNull();
  });

  it('is complete only with a member and a usable share for each', () => {
    expect(groupElements({}, 'en')).toBeNull();
    expect(groupElements({ a: '100', b: '' }, 'en')).toBeNull();
    expect(groupElements({ a: '100', b: '50' }, 'en')).toEqual([
      { uuid: 'a', sharePercent: 100 },
      { uuid: 'b', sharePercent: 50 },
    ]);
  });
});
