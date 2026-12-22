import { useTranslation } from 'react-i18next';
import { CostBarChart } from '@/components/charts/CostBarChart';
import type { EarningsGroupMode } from '@/components/charts/DividendBarChart';
import { PageSection } from '@/components/layout/Page';
import { CardContent } from '@/components/ui/Card';
import { QueryState } from '@/components/ui/QueryState';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { Skeleton } from '@/components/ui/Skeleton';
import { isOneOf, usePersistentState } from '@/hooks/usePersistentState';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useCostsQuery } from '@/hooks/useQueries';

const GROUP_MODES: readonly EarningsGroupMode[] = ['monthly', 'quarterly', 'annual'] as const;

/** Fees or taxes bar chart switching between monthly, quarterly and annual buckets. */
export function CostChartSection({ kind }: { kind: 'fees' | 'taxes' }) {
  const { t } = useTranslation();
  const { currency, dateRange } = usePortfolio();
  const [groupMode, setGroupMode] = usePersistentState<EarningsGroupMode>(`folio.costs.${kind}.group`, 'monthly', {
    isValid: isOneOf(GROUP_MODES),
  });
  const query = useCostsQuery(kind, dateRange);
  const data = query.data;
  const activeCurrency = data?.currency ?? currency;
  const title = t(kind === 'fees' ? 'costs.feesChartTitle' : 'costs.taxesChartTitle');
  const emptyTitle = t(kind === 'fees' ? 'costs.feesEmpty' : 'costs.taxesEmpty');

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
      <CardContent
        className={`px-1 pb-2.5 md:px-4 md:pb-4 transition-opacity duration-150 ${
          query.isPlaceholderData ? 'opacity-80' : 'opacity-100'
        }`}
      >
        <QueryState
          query={query}
          loading={<Skeleton className="h-[260px] w-full mx-2 md:mx-0" />}
          isEmpty={(d) => d.byMonth.length === 0 && d.byYear.length === 0}
          emptyTitle={emptyTitle}
        >
          {(d) => (
            <CostBarChart
              kind={kind}
              mode={groupMode}
              byMonth={d.byMonth}
              byQuarter={d.byQuarter}
              byYear={d.byYear}
              currency={activeCurrency}
              className="h-[250px] sm:h-[300px]"
            />
          )}
        </QueryState>
      </CardContent>
    </PageSection>
  );
}
