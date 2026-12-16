import { useMemo } from 'react';
import { Coins, Receipt, Wallet } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { DividendBySecurity, DividendsResponse } from '@/api/types';
import { DividendBarChart } from '@/components/charts/DividendBarChart';
import { KpiCard } from '@/components/domain/KpiCard';
import { TimeframeBar } from '@/components/domain/TimeframeBar';
import { Page, PageSection } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import type { DataTableColumn } from '@/components/ui/DataTable';
import { ListHeader } from '@/components/ui/ListHeader';
import { PagedList } from '@/components/ui/PagedList';
import { ListSkeleton, QueryError, QueryState } from '@/components/ui/QueryState';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { Skeleton } from '@/components/ui/Skeleton';
import { useOpenSecurity } from '@/hooks/useAppNavigation';
import { useEditActions } from '@/hooks/useEditActions';
import { usePageActions } from '@/hooks/usePageActions';
import { isOneOf, usePersistentState } from '@/hooks/usePersistentState';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useDividendsQuery, usePrefetchSecurity } from '@/hooks/useQueries';
import { byNumber, byText, useSortState, useSortedRows, type Comparator } from '@/hooks/useSort';
import { formatCurrency, formatDate } from '@/lib/format';

const BREAKDOWN_FIELDS = ['name', 'paymentsCount', 'lastPaymentDate', 'totalAmount'] as const;
type BreakdownSortField = (typeof BREAKDOWN_FIELDS)[number];
const BREAKDOWN_COMPARATORS: Record<BreakdownSortField, Comparator<DividendBySecurity>> = {
  name: byText((s) => s.name),
  paymentsCount: byNumber((s) => s.paymentsCount),
  lastPaymentDate: byText((s) => s.lastPaymentDate),
  totalAmount: byNumber((s) => s.totalAmount),
};
const GROUP_MODES = ['monthly', 'annual'] as const;
type GroupMode = (typeof GROUP_MODES)[number];
const BY_TOTAL_DESC: Comparator<DividendBySecurity> = (a, b) => b.totalAmount - a.totalAmount;

export function DividendsPage() {
  const { t } = useTranslation();
  const { currency, locale, dateRange } = usePortfolio();
  usePageActions(useEditActions({ kind: 'dividends' }));
  const [groupMode, setGroupMode] = usePersistentState<GroupMode>('folio.dividends.group', 'monthly', {
    isValid: isOneOf(GROUP_MODES),
  });

  const dividendsQuery = useDividendsQuery(dateRange);
  const data = dividendsQuery.data;
  const activeCurrency = data?.currency ?? currency;

  const isInitialLoading = !data && dividendsQuery.isPending;
  const hasInterest = (data?.totalInterest ?? 0) !== 0;

  return (
    <Page>
      <div className="space-y-0 md:space-y-5">
        <PageHeader title={t('dividends.title')} actions={<TimeframeBar className="w-full md:w-auto" />} />

        {dividendsQuery.isError ? (
          <QueryError query={dividendsQuery} />
        ) : (
          <>
            <section
              aria-label={t('dividends.title')}
              className="grid grid-cols-2 sm:grid-cols-3 gap-px bg-border border-b border-border md:bg-transparent md:border-none md:gap-4"
            >
              <KpiCard
                label={t('dividends.totalDividends')}
                value={formatCurrency(data?.totalDividends, activeCurrency, locale)}
                subValue={
                  hasInterest
                    ? `${t('dividends.interestLabel')} ${formatCurrency(data?.totalInterest, activeCurrency, locale)}`
                    : undefined
                }
                trend="positive"
                icon={<Coins className="h-4 w-4" />}
                loading={isInitialLoading}
                className="col-span-2 sm:col-span-1"
              />
              <KpiCard
                label={t('dividends.totalTaxes')}
                value={formatCurrency(data?.totalTaxes, activeCurrency, locale)}
                icon={<Receipt className="h-4 w-4" />}
                loading={isInitialLoading}
              />
              <KpiCard
                label={t('dividends.netDividends')}
                value={formatCurrency(data?.netEarnings, activeCurrency, locale)}
                trend={data && data.netEarnings > 0 ? 'positive' : 'neutral'}
                icon={<Wallet className="h-4 w-4" />}
                loading={isInitialLoading}
              />
            </section>

            <PageSection className="overflow-visible">
              <CardHeader>
                <div className="flex flex-wrap items-center gap-3">
                  <CardTitle>{t('dividends.chartTitle')}</CardTitle>
                  <div className="flex items-center gap-3 text-xs text-fg-muted">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-full bg-positive" aria-hidden="true" />
                      {t('dividends.dividendsLabel')}
                    </span>
                    {hasInterest && (
                      <span className="inline-flex items-center gap-1.5">
                        <span className="h-2.5 w-2.5 rounded-full bg-accent" aria-hidden="true" />
                        {t('dividends.interestLabel')}
                      </span>
                    )}
                  </div>
                </div>
                <SegmentedControl
                  value={groupMode}
                  onValueChange={setGroupMode}
                  ariaLabel={t('dividends.chartTitle')}
                  options={[
                    { value: 'monthly', label: t('dividends.monthly') },
                    { value: 'annual', label: t('dividends.annual') },
                  ]}
                />
              </CardHeader>
              <CardContent
                className={`px-1 pb-2.5 md:px-4 md:pb-4 transition-opacity duration-150 ${
                  dividendsQuery.isPlaceholderData ? 'opacity-80' : 'opacity-100'
                }`}
              >
                <QueryState
                  query={dividendsQuery}
                  loading={<Skeleton className="h-[260px] w-full mx-2 md:mx-0" />}
                  isEmpty={(d) => d.byMonth.length === 0 && d.byYear.length === 0}
                  emptyTitle={t('dividends.empty')}
                >
                  {(d) => (
                    <DividendBarChart
                      mode={groupMode}
                      byMonth={d.byMonth}
                      byYear={d.byYear}
                      currency={activeCurrency}
                      className="h-[250px] sm:h-[300px]"
                    />
                  )}
                </QueryState>
              </CardContent>
            </PageSection>
          </>
        )}
      </div>

      {!dividendsQuery.isError && <Breakdown data={data} currency={activeCurrency} />}
    </Page>
  );
}

/** Dividends per security (aggregate rows): a row opens the security page on its Dividends tab. */
function Breakdown({ data, currency }: { data: DividendsResponse | undefined; currency: string }) {
  const { t } = useTranslation();
  const { locale } = usePortfolio();
  const openSecurity = useOpenSecurity();
  const prefetchSecurity = usePrefetchSecurity();
  const sort = useSortState<BreakdownSortField>({
    fields: BREAKDOWN_FIELDS,
    initial: 'totalAmount',
    ascending: ['name'],
    persistKey: 'folio.dividends.sort',
  });
  const rows = useSortedRows(data?.bySecurity, sort, BREAKDOWN_COMPARATORS, BY_TOTAL_DESC);

  const columns = useMemo<DataTableColumn<DividendBySecurity>[]>(
    () => [
      {
        id: 'name',
        header: t('dividends.security'),
        sortKey: 'name',
        fill: true,
        cell: (sec) => <div className="font-medium text-fg truncate">{sec.name}</div>,
      },
      {
        id: 'paymentsCount',
        header: t('dividends.payments'),
        align: 'right',
        sortKey: 'paymentsCount',
        cellClassName: 'tabular-nums text-fg-muted whitespace-nowrap',
        cell: (sec) => sec.paymentsCount,
      },
      {
        id: 'lastPaymentDate',
        secondary: true,
        header: t('dividends.lastPayment'),
        align: 'right',
        sortKey: 'lastPaymentDate',
        cellClassName: 'tabular-nums text-fg-muted whitespace-nowrap',
        cell: (sec) => formatDate(sec.lastPaymentDate, locale),
      },
      {
        id: 'totalAmount',
        header: t('dividends.grossAmount'),
        align: 'right',
        sortKey: 'totalAmount',
        cellClassName: 'whitespace-nowrap font-semibold tabular-nums text-positive',
        cell: (sec) => formatCurrency(sec.totalAmount, currency, locale),
      },
    ],
    [t, locale, currency],
  );

  const renderMobileRow = (sec: DividendBySecurity) => ({
    main: (
      <>
        <div className="text-sm font-medium text-fg truncate">{sec.name}</div>
        <div className="text-xs text-fg-muted truncate tabular-nums">
          {sec.paymentsCount} {t('dividends.payments')}
          {sec.lastPaymentDate ? ` · ${formatDate(sec.lastPaymentDate, locale)}` : ''}
        </div>
      </>
    ),
    aside: (
      <span className="text-sm font-semibold tabular-nums text-positive whitespace-nowrap">
        {formatCurrency(sec.totalAmount, currency, locale)}
      </span>
    ),
  });

  return (
    <PageSection>
      <ListHeader
        summary={
          <>
            <span className="font-medium text-fg">{t('dividends.breakdownTitle')}</span>
            {data && ` · ${data.bySecurity.length}`}
          </>
        }
        sort={{
          state: sort,
          options: [
            { value: 'totalAmount', label: t('dividends.grossAmount') },
            { value: 'paymentsCount', label: t('dividends.payments') },
            { value: 'lastPaymentDate', label: t('dividends.lastPayment') },
            { value: 'name', label: t('dividends.security') },
          ],
        }}
      />
      {data ? (
        <PagedList
          rows={rows}
          columns={columns}
          getRowKey={(sec) => sec.securityUuid}
          renderMobileRow={renderMobileRow}
          sort={sort}
          rowType="aggregate"
          onRowClick={(sec) => openSecurity(sec.securityUuid, 'dividends')}
          prefetchRow={(sec) => prefetchSecurity(sec.securityUuid)}
          getRowAriaLabel={(sec) => sec.name}
          emptyTitle={t('dividends.empty')}
          compact
        />
      ) : (
        <ListSkeleton className="px-3.5 pb-3.5 md:px-5 md:pb-5" />
      )}
    </PageSection>
  );
}
