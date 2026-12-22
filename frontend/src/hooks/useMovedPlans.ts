import { useMemo } from 'react';
import type { PlanState } from '@/api/types';
import { persistentStore } from '@/hooks/usePersistentState';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { findMovedPlan, type MovedPlans } from '@/lib/plans';

const isMoved = (value: unknown) => typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * Plans renamed or deleted in this tab, kept as long as its history: pages of the old name are still in there, and
 * Back leads to them.
 */
export function useMovedPlans() {
  const { selectedFileId } = usePortfolio();
  return useMemo(() => {
    const key = `folio.plans.moved.${selectedFileId}`;
    const read = () => persistentStore.read<MovedPlans>(key, {}, { isValid: isMoved });
    return {
      record: (from: string, to: string | null) => {
        if (from !== to) persistentStore.write(key, { ...read(), [from]: to });
      },
      find: (name: string, plans: readonly Pick<PlanState, 'name'>[]) => findMovedPlan(name, read(), plans),
    };
  }, [selectedFileId]);
}
