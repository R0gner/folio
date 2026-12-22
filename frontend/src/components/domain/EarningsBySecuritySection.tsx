import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { DividendBySecurity } from '@/api/types';
import { ShowMaxEarnings } from '@/components/domain/ShowMax';
import { securityPath } from '@/lib/routes';
import { EarningsMatrix } from '@/components/domain/EarningsMatrix';
import { PageSection } from '@/components/layout/Page';
import { CardTitle } from '@/components/ui/Card';
import type { DataTableColumn } from '@/components/ui/DataTable';
import { ListHeader } from '@/components/ui/ListHeader';
import { PagedList } from '@/components/ui/PagedList';
import { ListSkeleton } from '@/components/ui/QueryState';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/Select';
import { useOpenSecurity } from '@/hooks/useAppNavigation';
import { usePersistentState } from '@/hooks/usePersistentState';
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
const BY_TOTAL_DESC: Comparator<DividendBySecurity> = (a, b) => b.totalAmount - a.totalAmount;

/**
 * Dividends per security (aggregate rows): a row opens the security page on its Dividends tab. With `limit` only
 * the largest payers, without the sort controls.
 */
export function EarningsBySecurity({ limit }: { limit?: number }) {
  const { t } = useTranslation();
  const { currency, locale, dateRange } = usePortfolio();
  const openSecurity = useOpenSecurity();
  const prefetchSecurity = usePrefetchSecurity();
  const dividendsQuery = useDividendsQuery(dateRange);
  const data = dividendsQuery.data;
  const activeCurrency = data?.currency ?? currency;

  const sort = useSortState<BreakdownSortField>({
    fields: BREAKDOWN_FIELDS,
    initial: 'totalAmount',
    ascending: ['name'],
    persistKey: 'folio.dividends.sort',
  });
  const sorted = useSortedRows(data?.bySecurity, sort, BREAKDOWN_COMPARATORS, BY_TOTAL_DESC);
  const rows = useMemo(
    () => (limit ? [...(data?.bySecurity ?? [])].sort(BY_TOTAL_DESC).slice(0, limit) : sorted),
    [limit, data, sorted],
  );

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
        cell: (sec) => formatCurrency(sec.totalAmount, activeCurrency, locale),
      },
    ],
    [t, locale, activeCurrency],
  );

  const renderMobileRow = (sec: DividendBySecurity) => ({
    main: (
      <>
        <div className="text-sm font-medium text-fg truncate">{sec.name}</div>
        <div className="text-xs text-fg-muted truncate tabular-nums">
          {t('dividends.paymentsSummary', { count: sec.paymentsCount })}
          {sec.lastPaymentDate ? ` · ${formatDate(sec.lastPaymentDate, locale)}` : ''}
        </div>
      </>
    ),
    aside: (
      <span className="text-sm font-semibold tabular-nums text-positive whitespace-nowrap">
        {formatCurrency(sec.totalAmount, activeCurrency, locale)}
      </span>
    ),
  });

  return (
    <>
      {!limit && (
        <ListHeader
          className="md:hidden border-t border-b-0 border-border"
          sticky={false}
          summary={t('list.sort')}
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
      )}
      {data ? (
        <PagedList
          rows={rows}
          columns={columns}
          getRowKey={(sec) => sec.securityUuid}
          renderMobileRow={renderMobileRow}
          sort={limit ? undefined : sort}
          rowType="aggregate"
          getRowHref={(sec) => securityPath(sec.securityUuid, 'dividends')}
          onRowClick={(sec) => openSecurity(sec.securityUuid, 'dividends')}
          prefetchRow={(sec) => prefetchSecurity(sec.securityUuid)}
          getRowAriaLabel={(sec) => sec.name}
          emptyTitle={t('dividends.empty')}
          emptyAction={<ShowMaxEarnings has={(d) => d.bySecurity.length > 0} />}
          borderedTop
          compact
        />
      ) : (
        <ListSkeleton className="px-3.5 pb-3.5 md:px-5 md:pb-5" />
      )}
    </>
  );
}

/** `total` = the list, `years` = a column per year, a year = its months. */
type Split = 'total' | 'years' | `${number}`;
const isSplit = (value: unknown) => typeof value === 'string' && /^(total|years|\d{4})$/.test(value);

/** Earnings per security on the earnings page: the totals of the period, or split by year or by month. */
export function EarningsBySecuritySection() {
  const { t } = useTranslation();
  const { data } = useDividendsQuery(usePortfolio().dateRange);
  const [chosen, setChosen] = usePersistentState<Split>('folio.dividends.split', 'total', { isValid: isSplit });
  const years = data?.calendar.years.map((y) => y.year) ?? [];
  // The chosen year can lie outside the period.
  const split = !data || chosen === 'total' || chosen === 'years' || years.includes(Number(chosen)) ? chosen : 'years';
  return (
    <PageSection
      title={
        <div className="flex flex-wrap items-baseline gap-x-3">
          <CardTitle>{t('dividends.breakdownTitle')}</CardTitle>
          {data && (
            <span className="text-xs text-fg-muted tabular-nums">{t('dividends.securityCount', { count: data.bySecurity.length })}</span>
          )}
        </div>
      }
      aside={
        data && (
          <Select value={split} onValueChange={(value) => setChosen(value as Split)}>
            <SelectTrigger size="sm" aria-label={t('dividends.split.label')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="total">{t('dividends.split.total')}</SelectItem>
              <SelectItem value="years">{t('dividends.split.years')}</SelectItem>
              {years.map((year) => (
                <SelectItem key={year} value={String(year)}>
                  {t('dividends.split.months', { year })}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )
      }
    >
      {split === 'total' ? <EarningsBySecurity /> : <EarningsMatrix period={split === 'years' ? 'years' : Number(split)} />}
    </PageSection>
  );
}
