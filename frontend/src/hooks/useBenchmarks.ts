import { useEffect, useMemo, useState } from 'react';
import type { BenchmarksResponse } from '@/api/types';
import { MAX_BENCHMARKS, assignSlots, type BenchmarkSlots } from '@/lib/benchmarks';
import { useBenchmarksMutation, useBenchmarksQuery } from './useQueries';

const NONE: BenchmarksResponse['benchmarks'] = [];

/** The securities the performance chart is compared with, each with its own lasting colour. */
export function useBenchmarks(picked: string | null) {
  const query = useBenchmarksQuery();
  const chosen = query.data?.benchmarks ?? NONE;
  const known = query.isSuccess;
  const mutation = useBenchmarksMutation();
  const uuids = useMemo(() => chosen.map((b) => b.securityUuid), [chosen]);
  const [remembered, setRemembered] = useState<BenchmarkSlots>({});
  const slots = useMemo(() => assignSlots(uuids, remembered), [uuids, remembered]);

  const change = (next: string[]) => {
    setRemembered(slots);
    mutation.mutate(next);
  };
  const add = (uuid: string) => {
    if (!uuids.includes(uuid) && uuids.length < MAX_BENCHMARKS) change([...uuids, uuid]);
  };

  // A security searched online comes back once, as soon as the stored choice is known.
  const [taken, setTaken] = useState(false);
  useEffect(() => {
    if (!picked || taken || !known) return;
    setTaken(true);
    add(picked);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [picked, taken, known]);

  return {
    uuids,
    full: uuids.length >= MAX_BENCHMARKS,
    mutation,
    add,
    remove: (uuid: string) => change(uuids.filter((u) => u !== uuid)),
    chosen,
    slots,
  };
}
