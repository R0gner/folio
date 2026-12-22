import { ChevronRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { ReportingPeriod } from '@/api/types';
import { CategorySheet } from '@/components/domain/CategoryFilter';
import { ScopeSelectItems } from '@/components/domain/ScopeSelectItems';
import { FormField } from '@/components/ui/FormField';
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/components/ui/Select';
import { useCategoryOptions } from '@/hooks/useCategoryOptions';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useScopeOptions } from '@/hooks/useScopeOptions';
import { TIMEFRAME_KEYS, filterValue, parseFilter } from '@/lib/dashboards';
import { periodLabel } from '@/lib/reportingPeriods';

const FOLLOW = 'follow';

interface ScopeFieldsProps {
  period: string | null;
  filter: string | null;
  /** Every custom period with its dates that can be chosen or is in use. */
  periods: readonly ReportingPeriod[];
  /** What happens without a choice: a tile follows its dashboard, a dashboard the app. */
  followPeriod: string;
  followFilter: string;
  /** The filter followed without a choice, where it is known: fixing one part keeps the other as it was. */
  followed?: string | null;
  /** False for a tile that shows the same for every period. */
  withPeriod?: boolean;
  onChange: (patch: { period?: string | null; filter?: string | null }) => void;
}

/** Period, account or depot, and categories a tile or dashboard fixes, or that it follows. */
export function ScopeFields({ period, filter, periods, followPeriod, followFilter, followed = null, withPeriod = true, onChange }: ScopeFieldsProps) {
  const { t } = useTranslation();
  const { locale } = usePortfolio();
  const { groups, nameOf } = useScopeOptions();
  const scope = filter ? parseFilter(filter) : null;
  const start = parseFilter(filter ?? followed ?? 'all');
  const categories = useCategoryOptions(scope?.categories ?? []);
  const known = TIMEFRAME_KEYS.some((k) => k === period) || periods.some((p) => p.code === period);
  const depot = scope && scope.depot !== 'all' ? scope.depot : null;
  const offered = depot !== null && groups.some((g) => g.options.some((o) => o.value === depot));
  // A retired depot, or a combination an API client stored: valid, but not in the list.
  const otherName = depot !== null && !offered ? nameOf(depot) : null;

  return (
    <>
      {withPeriod && (
        <FormField label={t('timeframes.label')} error={period && !known ? t('dashboards.periodMissing') : null}>
          {(field) => (
            <Select value={period ?? FOLLOW} onValueChange={(v) => onChange({ period: v === FOLLOW ? null : v })}>
              <SelectTrigger {...field} className="w-full">
                <SelectValue placeholder={period} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={FOLLOW}>{followPeriod}</SelectItem>
                {TIMEFRAME_KEYS.map((key) => (
                  <SelectItem key={key} value={key}>
                    {t(`dashboards.periods.${key}`)}
                  </SelectItem>
                ))}
                {/* Apart from the presets: the file may have a period with the same name. */}
                {periods.length > 0 && (
                  <SelectGroup>
                    <SelectLabel>{t('dashboards.filePeriods')}</SelectLabel>
                    {periods.map((p) => (
                      <SelectItem key={p.code} value={p.code}>
                        {periodLabel(p, t, locale)}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                )}
              </SelectContent>
            </Select>
          )}
        </FormField>
      )}
      <FormField label={t('controls.depotFilter')} error={depot !== null && !offered && otherName === null ? t('dashboards.filterMissing') : null}>
        {(field) => (
          <Select
            value={scope?.depot ?? FOLLOW}
            onValueChange={(v) => onChange({ filter: v === FOLLOW ? null : filterValue(v, start.categories) })}
          >
            <SelectTrigger {...field} className="w-full">
              <SelectValue placeholder={t('data.transactions.choose')} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={FOLLOW}>{followFilter}</SelectItem>
              <SelectItem value="all">{t('controls.allDepots')}</SelectItem>
              {depot !== null && otherName !== null && <SelectItem value={depot}>{otherName}</SelectItem>}
              <ScopeSelectItems groups={groups} />
            </SelectContent>
          </Select>
        )}
      </FormField>
      {categories.tree.length > 0 && (
        <FormField label={t('controls.categoryFilter')}>
          {(field) => (
            <CategorySheet
              value={scope?.categories ?? []}
              onApply={(next) => onChange({ filter: next.length === 0 && !scope ? null : filterValue(start.depot, next) })}
              trigger={
                <button
                  {...field}
                  type="button"
                  className="flex h-9 tap:h-11 w-full cursor-pointer items-center justify-between gap-2 rounded-lg border border-border bg-surface px-3 text-left text-sm text-fg hover:border-border-strong hover:bg-surface-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <span className="truncate">{scope ? categories.label : followFilter}</span>
                  <ChevronRight className="h-3.5 w-3.5 shrink-0 text-fg-muted" aria-hidden="true" />
                </button>
              }
            />
          )}
        </FormField>
      )}
    </>
  );
}
