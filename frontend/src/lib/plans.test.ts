import { describe, expect, it } from 'vitest';
import { findMovedPlan } from './plans';

const plans = [{ name: 'C' }, { name: 'Other' }];

describe('findMovedPlan', () => {
  it('follows every rename to the name of today', () => {
    expect(findMovedPlan('A', { A: 'B', B: 'C' }, plans)).toBe('C');
  });
  it('says when the plan was deleted, also after a rename', () => {
    expect(findMovedPlan('A', { A: 'B', B: null }, plans)).toBeNull();
  });
  it('knows nothing about other names, nor about a plan that vanished elsewhere', () => {
    expect(findMovedPlan('X', { A: 'B' }, plans)).toBeUndefined();
    expect(findMovedPlan('constructor', {}, plans)).toBeUndefined();
    expect(findMovedPlan('A', { A: 'B' }, plans)).toBeUndefined();
  });
  it('ends when a plan was renamed back and is gone now', () => {
    expect(findMovedPlan('A', { A: 'B', B: 'A' }, plans)).toBeUndefined();
  });
});
