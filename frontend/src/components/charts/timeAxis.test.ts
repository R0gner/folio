import { expect, test } from 'vitest';
import type { IsoDate } from '@/api/types';
import { timeAxisLabels } from '@/components/charts/timeAxis';
import { asIsoDate } from '@/lib/dates';

const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/** Weekdays from `from` for `days` calendar days, as a daily price axis has them (plain calendar math). */
function tradingDays(from: string, days: number): IsoDate[] {
  let [y, m, d] = from.split('-').map(Number);
  // Day of week by Zeller-style count from 1970-01-01 (a Thursday).
  const daysSinceEpoch = (yy: number, mm: number, dd: number) => {
    let n = 0;
    for (let yr = 1970; yr < yy; yr++) n += yr % 4 === 0 && (yr % 100 !== 0 || yr % 400 === 0) ? 366 : 365;
    for (let mo = 1; mo < mm; mo++) n += DAYS_IN_MONTH[mo - 1] + (mo === 2 && yy % 4 === 0 && (yy % 100 !== 0 || yy % 400 === 0) ? 1 : 0);
    return n + dd - 1;
  };
  const out: IsoDate[] = [];
  for (let i = 0; i < days; i++) {
    const weekday = (daysSinceEpoch(y, m, d) + 4) % 7; // 0 = Sunday
    if (weekday !== 0 && weekday !== 6) out.push(asIsoDate(`${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`));
    const leap = m === 2 && y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0) ? 1 : 0;
    d++;
    if (d > DAYS_IN_MONTH[m - 1] + leap) {
      d = 1;
      m++;
      if (m > 12) {
        m = 1;
        y++;
      }
    }
  }
  return out;
}

const labels = (dates: IsoDate[], width: number) => {
  const axis = timeAxisLabels(dates, 'de', width);
  return dates.flatMap((d, i) => (axis.interval(i) ? [axis.formatter(d)] : []));
};

test('one month on a phone: Monday labels without the year', () => {
  expect(labels(tradingDays('2026-11-13', 30), 320)).toEqual(['16.11.', '23.11.', '30.11.', '7.12.']);
});

test('one year: month labels, every second month on a phone, every month on a desktop', () => {
  const year = tradingDays('2025-12-13', 365);
  expect(labels(year, 320)).toEqual(['Jan 26', 'Mär 26', 'Mai 26', 'Jul 26', 'Sep 26', 'Nov 26']);
  expect(labels(year, 1000)).toHaveLength(11);
});

test('ten years: year labels', () => {
  expect(labels(tradingDays('2016-06-01', 3650), 320)).toEqual(['2018', '2020', '2022', '2024', '2026']);
});

test('no label close to either end, so the plot can run to the edges', () => {
  const dates = tradingDays('2026-01-01', 365);
  const axis = timeAxisLabels(dates, 'de', 320);
  const edge = Math.ceil(dates.length * 0.04);
  for (let i = 0; i < dates.length; i++) if (i < edge || i > dates.length - 1 - edge) expect(axis.interval(i)).toBe(false);
});
