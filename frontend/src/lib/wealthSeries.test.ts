import { expect, it } from 'vitest';
import { DEFAULT_WEALTH_SERIES, isWealthSeriesList, toggleWealthSeries } from './wealthSeries';

it('switches one series and keeps the order of the legend', () => {
  expect(toggleWealthSeries(DEFAULT_WEALTH_SERIES, 'investedCapital')).toEqual(['totalValue', 'gain']);
  expect(toggleWealthSeries(['totalValue', 'taxes'], 'gain')).toEqual(['totalValue', 'gain', 'taxes']);
  expect(toggleWealthSeries(['gain'], 'gain')).toEqual([]);
});

it('accepts only a stored list of known series', () => {
  expect(isWealthSeriesList(['fees', 'taxes'])).toBe(true);
  expect(isWealthSeriesList([])).toBe(true);
  expect(isWealthSeriesList(['fees', 'buys'])).toBe(false);
  expect(isWealthSeriesList('fees')).toBe(false);
});
