import { useEffect, useMemo, useState } from 'react';
import type { Benchmark } from '@/api/types';
import { MAX_BENCHMARKS, assignSlots, type BenchmarkSlots } from '@/lib/benchmarks';
import { useBenchmarksMutation, useBenchmarksQuery } from './useQueries';

const NONE: Benchmark[] = [];

/** The securities among them: only these need live quotes of their own, held ones are always loaded. */
export function comparedSecurities(benchmarks: readonly Benchmark[]): string[] {
  return benchmarks.filter((b) => b.kind === 'SECURITY').map((b) => b.id);
}

/** What the performance chart is compared with, each with its own lasting colour; `picked` is a security to add. */
export function useBenchmarks(picked: string | null) {
  const query = useBenchmarksQuery();
  const chosen = query.data?.benchmarks ?? NONE;
  const known = query.isSuccess;
  const mutation = useBenchmarksMutation();
  const ids = useMemo(() => chosen.map((b) => b.id), [chosen]);
  const [remembered, setRemembered] = useState<BenchmarkSlots>({});
  const slots = useMemo(() => assignSlots(ids, remembered), [ids, remembered]);

  const change = (next: Benchmark[]) => {
    setRemembered(slots);
    mutation.mutate(next);
  };
  const add = (benchmark: Benchmark) => {
    if (!ids.includes(benchmark.id) && ids.length < MAX_BENCHMARKS) change([...chosen, benchmark]);
  };

  // A security searched online comes back once, as soon as the stored choice is known.
  const [taken, setTaken] = useState(false);
  useEffect(() => {
    if (!picked || taken || !known) return;
    setTaken(true);
    // The report names it.
    add({ id: picked, kind: 'SECURITY', name: '' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [picked, taken, known]);

  return {
    ids,
    full: ids.length >= MAX_BENCHMARKS,
    mutation,
    add,
    remove: (id: string) => change(chosen.filter((b) => b.id !== id)),
    chosen,
    slots,
  };
}
