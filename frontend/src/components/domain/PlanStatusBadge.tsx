import { useTranslation } from 'react-i18next';
import type { PlanOverviewItem } from '@/api/types';
import { Badge } from '@/components/ui/Badge';

/** Says when a savings plan needs attention; nothing while its next booking is ahead. */
export function PlanStatusBadge({ status, className }: { status: PlanOverviewItem['status']; className?: string }) {
  const { t } = useTranslation();
  if (status === 'UPCOMING') return null;
  return (
    <Badge variant={status === 'DUE' ? 'warning' : 'default'} className={className}>
      {t(status === 'DUE' ? 'plans.due' : 'plans.dormant')}
    </Badge>
  );
}
