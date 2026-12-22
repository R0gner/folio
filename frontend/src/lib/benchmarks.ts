import type { IsoDate } from '@/api/types';
import { isoDateDayNumber } from './dates';

/** Comparison lines beside the accent-coloured portfolio, in this order; checked for colour blindness in both themes. */
export const BENCHMARK_COLORS = ['#d97706', '#0ea5a5', '#be185d'] as const;

/** The server allows no more either. */
export const MAX_BENCHMARKS = BENCHMARK_COLORS.length;

/** Which colour each compared security has: index into `BENCHMARK_COLORS` by security UUID. */
export type BenchmarkSlots = Readonly<Record<string, number>>;

/**
 * Keeps the slot a security already had, so removing one never repaints the others; new ones take the lowest free
 * slot in order.
 */
export function assignSlots(uuids: readonly string[], previous: BenchmarkSlots = {}): BenchmarkSlots {
  const slots: Record<string, number> = {};
  const taken = new Set<number>();
  for (const uuid of uuids) {
    const slot = previous[uuid];
    if (slot !== undefined && !taken.has(slot)) {
      slots[uuid] = slot;
      taken.add(slot);
    }
  }
  for (const uuid of uuids) {
    if (uuid in slots) continue;
    let slot = 0;
    while (taken.has(slot)) slot++;
    slots[uuid] = slot;
    taken.add(slot);
  }
  return slots;
}

/** Longer than weekends, holidays and late quotes, shorter than the usual delay of inflation figures. */
const LATE_QUOTES_DAYS = 10;

/** Whether a line stops so long before the end of the period that its return covers another time. */
export function endsEarly(lastDate: IsoDate, periodEnd: IsoDate): boolean {
  return isoDateDayNumber(periodEnd) - isoDateDayNumber(lastDate) > LATE_QUOTES_DAYS;
}
