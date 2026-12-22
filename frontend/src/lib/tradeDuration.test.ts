import { expect, test } from 'vitest';
import type { IsoDate } from '@/api/types';
import { formatTradeDuration, isAverageDuration } from '@/lib/tradeDuration';

const day = (d: number) => `2026-08-${String(d).padStart(2, '0')}` as IsoDate;
const trade = (entry: number, exit: number | null, holdingPeriodDays: number) => ({
  entryDate: day(entry),
  exitDate: exit === null ? null : day(exit),
  holdingPeriodDays,
});

test('one purchase: the days from start to end', () => {
  expect(formatTradeDuration(trade(1, 20, 19), 'de')).toBe('19 T.');
  expect(isAverageDuration(trade(1, 20, 18))).toBe(false);
  expect(isAverageDuration(trade(1, null, 19), day(20))).toBe(false);
});

test('later purchases make it an average, which the text says', () => {
  expect(formatTradeDuration(trade(1, 30, 17), 'de')).toBe('Ø 17 T.');
  expect(formatTradeDuration(trade(1, null, 5), 'en', day(20))).toBe('Ø 5 d');
});
