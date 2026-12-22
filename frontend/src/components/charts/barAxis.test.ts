import { expect, test } from 'vitest';
import type { TFunction } from 'i18next';
import { periodBarXAxis, type Period } from './barAxis';
import type { ChartThemeTokens } from './chartTheme';

const t = ((_key: string, { quarter, year }: { quarter: number; year: number }) => `Q${quarter} ${year}`) as unknown as TFunction;
const months = (count: number): Period[] =>
  Array.from({ length: count }, (_, i) => ({ year: 2019 + Math.floor(i / 12), yearMonth: `${2019 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}` }));

function shown(periods: Period[], widthPx: number): string[] {
  const { data, axisLabel } = periodBarXAxis(periods, { widthPx, tokens: {} as ChartThemeTokens, t, locale: 'de' }) as {
    data: string[];
    axisLabel: { interval: 0 | ((i: number) => boolean); formatter: (name: string, i: number) => string };
  };
  return data.flatMap((name, i) => (axisLabel.interval === 0 || axisLabel.interval(i) ? [axisLabel.formatter(name, i)] : []));
}

test('few bars are all named in full', () => {
  expect(shown(months(4), 320)).toEqual(['Jan. 2019', 'Feb. 2019', 'März 2019', 'Apr. 2019']);
  expect(shown([{ year: 2025 }, { year: 2026 }], 320)).toEqual(['2025', '2026']);
});

test('many months get the steps of the line charts', () => {
  expect(shown(months(12), 320)).toEqual(['Mär 19', 'Mai 19', 'Jul 19', 'Sep 19', 'Nov 19']);
  expect(shown(months(96), 320)).toEqual(['2020', '2022', '2024', '2026']);
});

test('many quarters are named by quarter until years fit better', () => {
  const quarters = (count: number) => Array.from({ length: count }, (_, i) => ({ year: 2019 + Math.floor(i / 4), quarter: (i % 4) + 1 }));
  expect(shown(quarters(8), 320)).toEqual(['Q2 2019', 'Q3 2019', 'Q4 2019', 'Q1 2020', 'Q2 2020', 'Q3 2020']);
  expect(shown(quarters(32), 320)).toEqual(['2020', '2022', '2024', '2026']);
});
