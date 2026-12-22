import { expect, test } from 'vitest';
import type { TFunction } from 'i18next';
import { assignSlots, comparisonId, endsEarly, sharedNames } from './benchmarks';
import { asIsoDate } from './dates';

test('colours follow the comparison: removing one leaves the others, a new one takes the gap', () => {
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

test('a depot with its account has an id of its own, every other filter is one already', () => {
  expect(comparisonId('depot,account')).toBe('depot:with-account');
  expect(comparisonId('depot')).toBe('depot');
  expect(comparisonId('all')).toBe('all');
  expect(comparisonId('depot,tax:cat')).toBe('depot,tax:cat');
});

test('a shared image names securities and categories, but no account, depot or group', () => {
  const t = ((key: string) => key) as unknown as TFunction;
  expect(
    sharedNames([{ kind: 'DEPOT', name: 'Joint' }, { kind: 'SECURITY', name: 'World' }, { kind: 'DEPOT', name: 'Kids' }], t),
  ).toEqual(['share.scopes.depot 1', 'World', 'share.scopes.depot 2']);
  expect(sharedNames([{ kind: 'GROUP', name: 'Family' }, { kind: 'CATEGORY', name: 'Equity' }], t)).toEqual(['share.scopes.group', 'Equity']);
});
