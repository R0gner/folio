import type { TFunction } from 'i18next';
import type { Benchmark, IsoDate } from '@/api/types';
import { isoDateDayNumber } from './dates';

/** Comparison lines beside the accent-coloured portfolio, in this order; checked for colour blindness in both themes. */
export const BENCHMARK_COLORS = ['#d97706', '#0ea5a5', '#be185d'] as const;

/** The server allows no more either. */
export const MAX_BENCHMARKS = BENCHMARK_COLORS.length;

/** Which colour each comparison has: index into `BENCHMARK_COLORS` by benchmark id. */
export type BenchmarkSlots = Readonly<Record<string, number>>;

/**
 * Keeps the slot a comparison already had, so removing one never repaints the others; new ones take the lowest free
 * slot in order.
 */
export function assignSlots(ids: readonly string[], previous: BenchmarkSlots = {}): BenchmarkSlots {
  const slots: Record<string, number> = {};
  const taken = new Set<number>();
  for (const id of ids) {
    const slot = previous[id];
    if (slot !== undefined && !taken.has(slot)) {
      slots[id] = slot;
      taken.add(slot);
    }
  }
  for (const id of ids) {
    if (id in slots) continue;
    let slot = 0;
    while (taken.has(slot)) slot++;
    slots[id] = slot;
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

/** The benchmark id of a filter scope: a depot with its reference account, joined by a comma there, has one of its own. */
export function comparisonId(scope: string): string {
  const [depot, account] = scope.split(',');
  return account && !scope.includes(':') ? `${depot}:with-account` : scope;
}

/** What a comparison is called; the server leaves the whole portfolio to the UI. */
export function benchmarkName({ kind, name }: Pick<Benchmark, 'kind' | 'name'>, t: TFunction): string {
  return kind === 'PORTFOLIO' ? t('dashboards.wholePortfolio') : name;
}

/** Names for a shared image: accounts, depots and groups are private, so it only says what they are, numbered if needed. */
export function sharedNames(benchmarks: readonly Pick<Benchmark, 'kind' | 'name'>[], t: TFunction): string[] {
  const labelOf = ({ kind, name }: Pick<Benchmark, 'kind' | 'name'>) => {
    switch (kind) {
      case 'DEPOT':
        return t('share.scopes.depot');
      case 'DEPOT_WITH_ACCOUNT':
        return t('share.scopes.depotWithAccount');
      case 'ACCOUNT':
        return t('share.scopes.account');
      case 'GROUP':
        return t('share.scopes.group');
      default:
        return name;
    }
  };
  const isPrivate = (b: Pick<Benchmark, 'kind'>) => !['SECURITY', 'PORTFOLIO', 'CATEGORY'].includes(b.kind);
  return benchmarks.map((b, i) => {
    const same = isPrivate(b) ? benchmarks.filter((o) => o.kind === b.kind) : [b];
    return same.length > 1 ? `${labelOf(b)} ${benchmarks.slice(0, i + 1).filter((o) => o.kind === b.kind).length}` : labelOf(b);
  });
}
