import { describe, expect, test } from 'vitest';
import type { IsoDate, TimeframeKey } from '@/api/types';
import {
  asIsoDate,
  dayBefore,
  endOfLastMonth, endOfLastYear, isIsoDate,
  isoDateDayNumber,
  monthStart,
  parseIsoDate,
  parseTimestamp,
  timeframeStart,
  todayIsoDate,
} from '@/lib/dates';

// vitest.config.ts runs this file once per time zone; this guards that the zone really applies.
test('runs in the configured time zone', () => {
  expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBe(import.meta.env.TZ);
});

describe('isIsoDate / asIsoDate', () => {
  test.each(['2024-02-29', '2000-02-29', '2023-12-31', '0001-01-01', '0099-06-15', '9999-12-31'])('accepts %s', (d) => {
    expect(isIsoDate(d)).toBe(true);
  });
  test.each(['2023-02-29', '1900-02-29', '2024-04-31', '2024-13-01', '2024-00-10', '2024-01-00', '2024-1-01', '2024-01-01T00:00', ' 2024-01-01', ''])(
    'rejects %j',
    (d) => {
      expect(isIsoDate(d)).toBe(false);
    },
  );
  test('rejects non-strings', () => {
    expect(isIsoDate(20240101)).toBe(false);
    expect(isIsoDate(null)).toBe(false);
  });
  test('asIsoDate throws on an invalid day', () => {
    expect(asIsoDate('2024-02-29')).toBe('2024-02-29');
    expect(() => asIsoDate('2023-02-29')).toThrow(RangeError);
  });
});

describe('parseIsoDate', () => {
  // The calendar day must survive in every zone (west of UTC once showed the previous day, #82/#234).
  test.each(['2024-02-29', '2024-03-31', '2024-10-27', '2024-03-10', '2024-11-03', '2024-12-31', '2025-01-01'])('%s is that local day at midnight', (d) => {
    const date = parseIsoDate(d as IsoDate);
    const [y, m, day] = d.split('-').map(Number);
    expect([date.getFullYear(), date.getMonth() + 1, date.getDate()]).toEqual([y, m, day]);
    expect([date.getHours(), date.getMinutes()]).toEqual([0, 0]);
  });
  test('years below 100 are not mapped to 19xx', () => {
    expect(parseIsoDate('0099-06-15' as IsoDate).getFullYear()).toBe(99);
  });
  test('invalid input gives an invalid Date', () => {
    expect(Number.isNaN(parseIsoDate('29.02.2024' as IsoDate).getTime())).toBe(true);
  });
});

test('parseTimestamp reads the offset (an instant, not a calendar day)', () => {
  expect(parseTimestamp('2024-03-31T01:30:00+02:00').getTime()).toBe(parseTimestamp('2024-03-30T23:30:00Z').getTime());
});

test('isoDateDayNumber counts whole days across DST changes and leap days', () => {
  const n = (d: string) => isoDateDayNumber(d as IsoDate);
  expect(n('1970-01-01')).toBe(0);
  expect(n('2024-03-31') - n('2024-03-30')).toBe(1); // EU spring forward
  expect(n('2024-11-04') - n('2024-11-03')).toBe(1); // US fall back
  expect(n('2024-03-01') - n('2024-02-28')).toBe(2);
  expect(n('2025-01-01') - n('2024-01-01')).toBe(366);
  expect(n('garbage')).toBe(0);
});

test('dayBefore', () => {
  // 2024-03-31 and 2024-10-27 are the days the clocks change in Berlin.
  expect(['2024-03-01', '2024-01-01', '2024-03-31', '2024-04-01', '2024-10-28'].map((d) => dayBefore(d as IsoDate))).toEqual([
    '2024-02-29', '2023-12-31', '2024-03-30', '2024-03-31', '2024-10-27',
  ]);
});

test('endOfLastMonth and endOfLastYear', () => {
  const at = (day: string) => {
    const date = parseIsoDate(day as IsoDate);
    date.setHours(23, 59);
    return [endOfLastMonth(date), endOfLastYear(date)];
  };
  expect(at('2024-03-31')).toEqual(['2024-02-29', '2023-12-31']);
  expect(at('2025-01-01')).toEqual(['2024-12-31', '2024-12-31']);
  expect(at('2025-12-31')).toEqual(['2025-11-30', '2024-12-31']);
});

test('monthStart', () => {
  expect(monthStart('2024-02')).toBe('2024-02-01');
});

test('todayIsoDate is the local calendar day', () => {
  expect(isIsoDate(todayIsoDate())).toBe(true);
  const now = new Date();
  expect(todayIsoDate()).toBe(
    `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`,
  );
});

describe('timeframeStart', () => {
  const KEYS: TimeframeKey[] = ['1M', '3M', 'YTD', '1Y', '3Y', '5Y'];
  const starts = (today: string) => KEYS.map((k) => timeframeStart(k, parseIsoDate(today as IsoDate)));

  test('MAX has no start', () => {
    expect(timeframeStart('MAX')).toBeUndefined();
  });
  test('ordinary day', () => {
    expect(starts('2024-06-15')).toEqual(['2024-05-15', '2024-03-15', '2023-12-31', '2023-06-15', '2021-06-15', '2019-06-15']);
  });
  // Like PP's LocalDate.minusMonths: clamp to the target month's last day instead of overflowing.
  test('month end clamps (31st -> shorter month)', () => {
    expect(starts('2024-03-31')).toEqual(['2024-02-29', '2023-12-31', '2023-12-31', '2023-03-31', '2021-03-31', '2019-03-31']);
    expect(starts('2024-05-31')).toEqual(['2024-04-30', '2024-02-29', '2023-12-31', '2023-05-31', '2021-05-31', '2019-05-31']);
    expect(starts('2023-03-31')[0]).toBe('2023-02-28');
  });
  test('leap day minus whole years lands on Feb 28', () => {
    expect(starts('2024-02-29')).toEqual(['2024-01-29', '2023-11-29', '2023-12-31', '2023-02-28', '2021-02-28', '2019-02-28']);
  });
  test('year boundary', () => {
    expect(starts('2024-01-31')).toEqual(['2023-12-31', '2023-10-31', '2023-12-31', '2023-01-31', '2021-01-31', '2019-01-31']);
    expect(starts('2024-01-01')[2]).toBe('2023-12-31');
  });
  test('DST change days (EU and US)', () => {
    expect(starts('2024-03-31')[0]).toBe('2024-02-29');
    expect(starts('2024-10-27')[0]).toBe('2024-09-27');
    expect(starts('2024-03-10')[0]).toBe('2024-02-10');
    expect(starts('2024-11-03')[0]).toBe('2024-10-03');
  });
  test('uses the local day of a late-evening "now"', () => {
    const lateEvening = parseIsoDate('2024-03-31' as IsoDate);
    lateEvening.setHours(23, 59);
    expect(timeframeStart('1M', lateEvening)).toBe('2024-02-29');
  });
});
