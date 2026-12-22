import type { RebalancingCategory, RebalancingPosition, RebalancingReport } from '@/api/types';

/**
 * Whether anyone has set targets. PP gives every new category 100 % (older files: 0 %), so several top-level
 * categories that all still have that weight mean nobody has; the amounts would be meaningless.
 */
export function hasTargetWeights({ weightsComplete, categories }: Pick<RebalancingReport, 'weightsComplete' | 'categories'>): boolean {
  if (weightsComplete) return categories.length > 0;
  const untouched = (weight: number) => categories.every((c) => c.targetWeight === weight);
  return !untouched(1) && !untouched(0);
}

/** Categories whose sub-categories, at any depth, miss 100 %: these and everything above them, as ids. */
export function unevenCategoryIds(categories: readonly RebalancingCategory[]): string[] {
  return categories.flatMap((c) => {
    const below = unevenCategoryIds(c.children);
    return c.weightsComplete && below.length === 0 ? [] : [c.id, ...below];
  });
}

/** What to do with a security or cash account; also the name of its text. */
export function positionAction({ kind, included, change }: Pick<RebalancingPosition, 'kind' | 'included' | 'change'>) {
  if (!included) return 'excluded';
  if (!change) return 'keep';
  if (kind === 'ACCOUNT') return change > 0 ? 'payIn' : 'payOut';
  return change > 0 ? 'buy' : 'sell';
}
