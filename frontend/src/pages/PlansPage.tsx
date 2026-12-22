import { useTranslation } from 'react-i18next';
import { PlanKpis } from '@/components/domain/PlanKpis';
import { PlanListSection } from '@/components/domain/PlanListSection';
import { Page } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { useEditActions } from '@/hooks/useEditActions';
import { usePageActions } from '@/hooks/usePageActions';

/** Savings plans: what they book per month and when each one books next. Editing happens in `/data/plans`. */
export function PlansPage() {
  const { t } = useTranslation();
  usePageActions(useEditActions({ kind: 'plans' }));
  return (
    <Page>
      <PageHeader title={t('plans.title')} />
      <PlanKpis />
      <PlanListSection />
    </Page>
  );
}
