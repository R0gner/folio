import { useTranslation } from 'react-i18next';
import { Badge } from '@/components/ui/Badge';
import { useCategoryOptions } from '@/hooks/useCategoryOptions';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useAccountsQuery } from '@/hooks/useQueries';
import { parseFilter } from '@/lib/dashboards';
import { periodLabel, periodShortLabel } from '@/lib/reportingPeriods';
import type { ReportingPeriod } from '@/api/types';

function ScopeBadge({ text, title = text }: { text: string; title?: string }) {
  return (
    <Badge title={title} className="block max-w-20 truncate text-[11px] md:max-w-40">
      {text}
    </Badge>
  );
}

function CategoryBadge() {
  const { label } = useCategoryOptions();
  return <ScopeBadge text={label} />;
}

function DepotBadge({ id }: { id: string }) {
  const { data } = useAccountsQuery();
  const name = [...(data?.portfolios ?? []), ...(data?.accounts ?? [])].find((o) => o.uuid === id)?.name;
  return name ? <ScopeBadge text={name} /> : null;
}

/**
 * What a tile or dashboard fixes instead of following the app, so that a figure for one year or one depot is
 * never read as the whole. Goes inside its `ScopeProvider`.
 */
export function ScopeBadges({ period, filter, periods }: { period: string | null; filter: string | null; periods: readonly ReportingPeriod[] }) {
  const { t } = useTranslation();
  const { locale } = usePortfolio();
  if (!period && !filter) return null;
  const custom = periods.find((p) => p.code === period);
  const scope = filter ? parseFilter(filter) : null;
  return (
    <span className="flex min-w-0 shrink-0 items-center gap-1">
      {period &&
        (custom ? (
          <ScopeBadge text={periodShortLabel(custom, t)} title={periodLabel(custom, t, locale)} />
        ) : (
          <ScopeBadge text={t(`timeframes.${period}`, { defaultValue: period })} />
        ))}
      {scope && scope.depot !== 'all' && <DepotBadge id={scope.depot} />}
      {scope && scope.categories.length > 0 && <CategoryBadge />}
      {scope && scope.depot === 'all' && scope.categories.length === 0 && <ScopeBadge text={t('dashboards.wholePortfolio')} />}
    </span>
  );
}
