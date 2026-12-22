import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { CostBarChart } from '@/components/charts/CostBarChart';
import type { EarningsGroupMode } from '@/components/charts/DividendBarChart';
import { ShowMaxCosts } from '@/components/domain/ShowMax';
import { PageSection } from '@/components/layout/Page';
import { costsShareModel } from '@/components/share/earningsShareModel';
import { CardContent } from '@/components/ui/Card';
import { QueryState } from '@/components/ui/QueryState';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { Skeleton } from '@/components/ui/Skeleton';
import { useShareImage } from '@/hooks/usePageActions';
import { isOneOf, usePersistentState } from '@/hooks/usePersistentState';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useCostsQuery } from '@/hooks/useQueries';
import { shareSubtitle } from '@/lib/shareImage/subtitle';

const GROUP_MODES: readonly EarningsGroupMode[] = ['monthly', 'quarterly', 'annual'] as const;

/** Net fees or taxes of the period as bars per month, quarter or year. */
export function CostChart({ kind, mode }: { kind: 'fees' | 'taxes'; mode: EarningsGroupMode }) {
  const { t } = useTranslation();
  const { dateRange } = usePortfolio();
  const query = useCostsQuery(kind, dateRange);
  return (
    <CardContent
      className={`px-1 pb-2.5 md:px-4 md:pb-4 transition-opacity duration-150 ${
        query.isPlaceholderData ? 'opacity-80' : 'opacity-100'
      }`}
    >
      <QueryState
        query={query}
        loading={<Skeleton className="h-[260px] w-full mx-2 md:mx-0" />}
        isEmpty={(d) => d.byMonth.length === 0 && d.byYear.length === 0}
        emptyTitle={t(kind === 'fees' ? 'costs.feesEmpty' : 'costs.taxesEmpty')}
        emptyAction={<ShowMaxCosts kind={kind} has={(d) => d.byYear.length > 0} />}
      >
        {(d) => (
          <CostBarChart
            kind={kind}
            mode={mode}
            byMonth={d.byMonth}
            byQuarter={d.byQuarter}
            byYear={d.byYear}
            currency={d.currency}
            className="h-[250px] sm:h-[300px]"
          />
        )}
      </QueryState>
    </CardContent>
  );
}

/** The chart on the fees and taxes tabs, with a switch between monthly, quarterly and annual bars. */
export function CostChartSection({ kind }: { kind: 'fees' | 'taxes' }) {
  const { t } = useTranslation();
  const [groupMode, setGroupMode] = usePersistentState<EarningsGroupMode>(`folio.costs.${kind}.group`, 'monthly', {
    isValid: isOneOf(GROUP_MODES),
  });
  const { dateRange, filter, locale } = usePortfolio();
  const { data } = useCostsQuery(kind, dateRange);
  const shareModel = useMemo(
    () =>
      data && data.byYear.length > 0
        ? costsShareModel(data, { mode: groupMode, subtitle: (lead) => shareSubtitle({ lead, from: data.from, to: data.to, filter }, t, locale) }, t)
        : null,
    [data, groupMode, filter, t, locale],
  );
  useShareImage(shareModel);
  const title = t(kind === 'fees' ? 'costs.feesChartTitle' : 'costs.taxesChartTitle');

  return (
    <PageSection
      className="overflow-visible"
      title={title}
      aside={
        <SegmentedControl
          value={groupMode}
          onValueChange={setGroupMode}
          ariaLabel={title}
          options={[
            { value: 'monthly', label: t('dividends.monthly') },
            { value: 'quarterly', label: t('dividends.quarterly') },
            { value: 'annual', label: t('dividends.annual') },
          ]}
        />
      }
    >
      <CostChart kind={kind} mode={groupMode} />
    </PageSection>
  );
}
