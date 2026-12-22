import type { TFunction } from 'i18next';
import type { PlanState } from '@/api/types';

/** Names plans had before, with the name each was given; null for a deleted plan. */
export type MovedPlans = Record<string, string | null>;

/**
 * Where a plan that is no longer called `name` went: its name today, null when it was deleted, undefined when nothing
 * is known about it. Plans have no id, so an address from before a rename only leads on through this.
 */
export function findMovedPlan(name: string, moved: MovedPlans, plans: readonly Pick<PlanState, 'name'>[]): string | null | undefined {
  const seen = new Set<string>();
  for (let at = name; Object.hasOwn(moved, at) && !seen.has(at); ) {
    seen.add(at);
    const next = moved[at];
    if (next === null || plans.some((p) => p.name === next)) return next;
    at = next;
  }
  return undefined;
}

/** How often a savings plan books: "monthly", "every 2 weeks". */
export function planInterval(plan: Pick<PlanState, 'intervalMonths' | 'intervalWeeks'>, t: TFunction): string {
  return plan.intervalWeeks
    ? t('data.plans.everyWeeks', { count: plan.intervalWeeks })
    : t('data.plans.everyMonths', { count: plan.intervalMonths ?? 1 });
}

/** What a savings plan books: the security, else the kind of cash booking. */
export function planSubject(plan: Pick<PlanState, 'securityName' | 'type'>, t: TFunction): string {
  return plan.securityName ?? t(`data.plans.types.${plan.type}`, { defaultValue: plan.type });
}
