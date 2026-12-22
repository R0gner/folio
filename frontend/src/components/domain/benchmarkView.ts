import type { TFunction } from 'i18next';
import type { Benchmark, PerformanceResponse } from '@/api/types';
import type { ChartBenchmark } from '@/components/charts/PerformanceChart';
import type { BenchmarkChip } from '@/components/domain/BenchmarkChips';
import { BENCHMARK_COLORS, benchmarkName, endsEarly, type BenchmarkSlots } from '@/lib/benchmarks';

function lastValue(values: readonly (number | null)[]): number | null {
  for (let i = values.length - 1; i >= 0; i--) if (values[i] !== null) return values[i];
  return null;
}

/** Lines and legend for a loaded report; one added since has no line yet. */
export function benchmarkView(
  report: PerformanceResponse | undefined,
  chosen: readonly Benchmark[],
  slots: BenchmarkSlots,
  t: TFunction,
): { lines: ChartBenchmark[]; chips: BenchmarkChip[] } {
  const lines: ChartBenchmark[] = [];
  const chips = chosen.map((benchmark) => {
    const series = report?.benchmarks.find((b) => b.id === benchmark.id);
    const color = BENCHMARK_COLORS[slots[benchmark.id]];
    const name = benchmarkName(benchmark, t) || (series?.name ?? '…');
    if (series) lines.push({ name, color, values: series.values });
    return {
      id: benchmark.id,
      kind: benchmark.kind,
      name,
      color,
      value: series && lastValue(series.values),
      endsOn: report && series?.lastDate && endsEarly(series.lastDate, report.to) ? series.lastDate : undefined,
    };
  });
  return { lines, chips };
}
