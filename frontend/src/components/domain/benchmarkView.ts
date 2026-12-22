import type { BenchmarksResponse, PerformanceResponse } from '@/api/types';
import type { ChartBenchmark } from '@/components/charts/PerformanceChart';
import type { BenchmarkChip } from '@/components/domain/BenchmarkChips';
import { BENCHMARK_COLORS, endsEarly, type BenchmarkSlots } from '@/lib/benchmarks';

function lastValue(values: readonly (number | null)[]): number | null {
  for (let i = values.length - 1; i >= 0; i--) if (values[i] !== null) return values[i];
  return null;
}

/** Lines and legend for a loaded report; a security added since has no line yet. */
export function benchmarkView(
  report: PerformanceResponse | undefined,
  chosen: BenchmarksResponse['benchmarks'],
  slots: BenchmarkSlots,
): { lines: ChartBenchmark[]; chips: BenchmarkChip[] } {
  const lines: ChartBenchmark[] = [];
  const chips = chosen.map(({ securityUuid: uuid, name: chosenName }) => {
    const series = report?.benchmarks.find((b) => b.securityUuid === uuid);
    const color = BENCHMARK_COLORS[slots[uuid]];
    const name = chosenName || (series?.name ?? '…');
    if (series) lines.push({ name, color, values: series.values });
    return {
      uuid,
      name,
      color,
      value: series && lastValue(series.values),
      endsOn: report && series?.lastDate && endsEarly(series.lastDate, report.to) ? series.lastDate : undefined,
    };
  });
  return { lines, chips };
}
