import type { TFunction } from 'i18next';
import type { PlanState } from '@/api/types';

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
