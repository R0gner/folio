import { describe, expect, it } from 'vitest';
import { isFlat } from './categoryTree';

describe('isFlat', () => {
  it('is true only when no category has children', () => {
    expect(isFlat([])).toBe(true);
    expect(isFlat([{ children: [] }, { children: [] }])).toBe(true);
    expect(isFlat([{ children: [] }, { children: [{}] }])).toBe(false);
  });
});
