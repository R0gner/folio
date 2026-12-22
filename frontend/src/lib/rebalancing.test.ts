import { describe, expect, it } from 'vitest';
import type { RebalancingCategory } from '@/api/types';
import { amountToInvest, hasTargetWeights, positionAction, unevenCategoryIds } from '@/lib/rebalancing';

const category = (targetWeight: number, over: Partial<RebalancingCategory> = {}): RebalancingCategory => ({
  id: String(targetWeight),
  name: 'Category',
  color: null,
  targetWeight,
  actualWeight: 0,
  targetValue: 0,
  actualValue: 0,
  change: 0,
  weightsComplete: true,
  children: [],
  ...over,
});

describe('hasTargetWeights', () => {
  it('is false while every category has the weight PP gave it', () => {
    expect(hasTargetWeights({ weightsComplete: false, categories: [category(1), category(1)] })).toBe(false);
    expect(hasTargetWeights({ weightsComplete: false, categories: [category(0), category(0)] })).toBe(false);
    expect(hasTargetWeights({ weightsComplete: true, categories: [] })).toBe(false);
  });

  it('is true once weights are set, complete or not', () => {
    expect(hasTargetWeights({ weightsComplete: true, categories: [category(1)] })).toBe(true);
    expect(hasTargetWeights({ weightsComplete: true, categories: [category(0.7), category(0.3)] })).toBe(true);
    expect(hasTargetWeights({ weightsComplete: false, categories: [category(0.7), category(0)] })).toBe(true);
  });
});

it('finds uneven weights at any depth', () => {
  const uneven = category(1, { id: 'uneven', weightsComplete: false, children: [category(0.5)] });
  expect(unevenCategoryIds([category(1)])).toEqual([]);
  expect(unevenCategoryIds([category(1, { id: 'top', children: [uneven, category(0)] })])).toEqual(['top', 'uneven']);
});

it('names what to do with a position', () => {
  const action = (kind: 'SECURITY' | 'ACCOUNT', change: number | null, included = true) =>
    positionAction({ kind, change, included });
  expect(action('SECURITY', 5)).toBe('buy');
  expect(action('SECURITY', -5)).toBe('sell');
  expect(action('ACCOUNT', 5)).toBe('payIn');
  expect(action('ACCOUNT', -5)).toBe('payOut');
  expect(action('SECURITY', 0)).toBe('keep');
  expect(action('SECURITY', null, false)).toBe('excluded');
});

it('reads the amount to invest', () => {
  expect(amountToInvest('1.234,567', false, 'de')).toBe(1234.57);
  expect(amountToInvest('500', true, 'en')).toBe(-500);
  expect(amountToInvest('-500', false, 'en')).toBe(-500);
  expect(amountToInvest(' ', true, 'en')).toBe(0);
  expect(amountToInvest('0', true, 'en')).toBe(0);
  expect(amountToInvest('abc', false, 'en')).toBeNull();
  expect(amountToInvest('2000000000000', false, 'en')).toBeNull();
});
