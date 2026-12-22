import { describe, expect, test } from 'vitest';
import type { IsoDate } from '@/api/types';
import { dayChangeText } from '@/lib/dayChange';

// Intl separates with (narrow) no-break spaces; compare with plain spaces.
const plain = (s: string | undefined) => s?.replace(/[\u00a0\u202f]/g, ' ');
const d = (s: string) => s as IsoDate;

/** Friday 2024-03-29, the last trading day before Easter and before a DST change. */
const kpis = { dayChange: 355.07, dayChangePct: 0.0038, dayChangeDate: d('2024-03-29') };

describe('dayChangeText', () => {
  test.each([
    ['the same day', '2024-03-29', '+355,07 € (+0,38 %)', '+€355.07 (+0.38%)'],
    ['Sunday', '2024-03-31', '+355,07 € (+0,38 %) · Freitag', '+€355.07 (+0.38%) · Friday'],
    ['six days later', '2024-04-04', '+355,07 € (+0,38 %) · Freitag', '+€355.07 (+0.38%) · Friday'],
    ['seven days later', '2024-04-05', '+355,07 € (+0,38 %) · 29. März 2024', '+€355.07 (+0.38%) · Mar 29, 2024'],
    ['a browser still on the day before', '2024-03-28', '+355,07 € (+0,38 %) · 29. März 2024', '+€355.07 (+0.38%) · Mar 29, 2024'],
  ])('%s', (_, today, de, en) => {
    expect(plain(dayChangeText(kpis, 'EUR', 'de', undefined, d(today)))).toBe(de);
    expect(plain(dayChangeText(kpis, 'EUR', 'en', undefined, d(today)))).toBe(en);
  });

  test('a day without a change is shown, too', () => {
    const flat = { ...kpis, dayChange: 0, dayChangePct: 0 };
    expect(plain(dayChangeText(flat, 'EUR', 'de', undefined, d('2024-03-29')))).toBe('0,00 € (0,00 %)');
    expect(plain(dayChangeText(flat, 'EUR', 'en', undefined, d('2024-03-30')))).toBe('€0.00 (0.00%) · Friday');
  });

  test('the time of the quote stands for today only', () => {
    expect(plain(dayChangeText(kpis, 'EUR', 'de', '14:30', d('2024-03-29')))).toBe('+355,07 € (+0,38 %) · 14:30');
    expect(plain(dayChangeText(kpis, 'EUR', 'de', '14:30', d('2024-03-30')))).toBe('+355,07 € (+0,38 %) · Freitag');
  });

  test('no text without a day', () => {
    expect(dayChangeText({ dayChange: 0, dayChangePct: null, dayChangeDate: null }, 'EUR', 'en')).toBeUndefined();
    expect(dayChangeText(undefined, 'EUR', 'en')).toBeUndefined();
  });
});
