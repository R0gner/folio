import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { AccountEarnings } from '@/api/types';
import { ShowMaxEarnings } from '@/components/domain/ShowMax';
import { PageSection } from '@/components/layout/Page';
import type { DataTableColumn } from '@/components/ui/DataTable';
import { ListHeader } from '@/components/ui/ListHeader';
import { PagedList } from '@/components/ui/PagedList';
import { ListSkeleton } from '@/components/ui/QueryState';
import { useOpenAccount } from '@/hooks/useAppNavigation';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useDividendsQuery } from '@/hooks/useQueries';
import { byNumber, byText, useSortState, useSortedRows, type Comparator } from '@/hooks/useSort';
import { accountPath } from '@/lib/routes';
import { cn } from '@/lib/cn';
import { formatCurrency, formatDate } from '@/lib/format';

const ACCOUNT_FIELDS = ['name', 'paymentsCount', 'dividends', 'interest', 'taxes', 'netAmount', 'totalAmount'] as const;
type AccountSortField = (typeof ACCOUNT_FIELDS)[number];
const ACCOUNT_COMPARATORS: Record<AccountSortField, Comparator<AccountEarnings>> = {
  name: byText((a) => a.name),
  paymentsCount: byNumber((a) => a.paymentsCount),
  dividends: byNumber((a) => a.dividends),
  interest: byNumber((a) => a.interest),
  taxes: byNumber((a) => a.taxes),
  netAmount: byNumber((a) => a.netAmount),
  totalAmount: byNumber((a) => a.totalAmount),
};
const BY_TOTAL_DESC: Comparator<AccountEarnings> = (a, b) => b.totalAmount - a.totalAmount;

function amountTone(value: number): string {
  if (value > 0) return 'text-positive';
  if (value < 0) return 'text-negative';
  return 'text-fg';
}

/** Earnings per cash account (dividends + interest): a row opens the account detail page. */
export function EarningsByAccountSection() {
  const { t } = useTranslation();
  const { currency, locale, dateRange } = usePortfolio();
  const openAccount = useOpenAccount();
  const dividendsQuery = useDividendsQuery(dateRange);
  const data = dividendsQuery.data;
  const activeCurrency = data?.currency ?? currency;
  const hasInterest = (data?.totalInterest ?? 0) !== 0 || (data?.byAccount.some((a) => a.interest !== 0) ?? false);

  const sort = useSortState<AccountSortField>({
    fields: ACCOUNT_FIELDS,
    initial: 'totalAmount',
    ascending: ['name'],
    persistKey: 'folio.dividends.accountSort',
  });
  const rows = useSortedRows(data?.byAccount, sort, ACCOUNT_COMPARATORS, BY_TOTAL_DESC);

  const columns = useMemo<DataTableColumn<AccountEarnings>[]>(() => {
    const cols: DataTableColumn<AccountEarnings>[] = [
      {
        id: 'name',
        header: t('dividends.account'),
        sortKey: 'name',
        fill: true,
        cell: (acc) => <div className="font-medium text-fg truncate">{acc.name}</div>,
      },
      {
        id: 'paymentsCount',
        header: t('dividends.payments'),
        align: 'right',
        sortKey: 'paymentsCount',
        cellClassName: 'tabular-nums text-fg-muted whitespace-nowrap',
        cell: (acc) => acc.paymentsCount,
      },
    ];
    if (hasInterest) {
      cols.push(
        {
          id: 'dividends',
          secondary: true,
          header: t('dividends.dividendsLabel'),
          align: 'right',
          sortKey: 'dividends',
          cellClassName: 'tabular-nums text-fg-muted whitespace-nowrap',
          cell: (acc) => formatCurrency(acc.dividends, activeCurrency, locale),
        },
        {
          id: 'interest',
          secondary: true,
          header: t('dividends.interestLabel'),
          align: 'right',
          sortKey: 'interest',
          cellClassName: 'tabular-nums text-fg-muted whitespace-nowrap',
          cell: (acc) => formatCurrency(acc.interest, activeCurrency, locale),
        },
      );
    }
    cols.push(
      {
        id: 'taxes',
        secondary: true,
        header: t('dividends.taxes'),
        align: 'right',
        sortKey: 'taxes',
        cellClassName: 'tabular-nums text-fg-muted whitespace-nowrap',
        cell: (acc) => formatCurrency(acc.taxes, activeCurrency, locale),
      },
      {
        id: 'netAmount',
        secondary: true,
        header: t('dividends.netAmount'),
        align: 'right',
        sortKey: 'netAmount',
        cellClassName: 'tabular-nums text-fg-muted whitespace-nowrap',
        cell: (acc) => formatCurrency(acc.netAmount, activeCurrency, locale),
      },
      {
        id: 'totalAmount',
        header: t('dividends.grossAmount'),
        align: 'right',
        sortKey: 'totalAmount',
        cellClassName: 'whitespace-nowrap font-semibold tabular-nums',
        cell: (acc) => (
          <span className={amountTone(acc.totalAmount)}>
            {formatCurrency(acc.totalAmount, activeCurrency, locale)}
          </span>
        ),
      },
    );
    return cols;
  }, [t, locale, activeCurrency, hasInterest]);

  const renderMobileRow = (acc: AccountEarnings) => ({
    main: (
      <>
        <div className="text-sm font-medium text-fg truncate">{acc.name}</div>
        <div className="text-xs text-fg-muted truncate tabular-nums">
          {t('dividends.paymentsSummary', { count: acc.paymentsCount })}
          {acc.lastPaymentDate ? ` · ${formatDate(acc.lastPaymentDate, locale)}` : ''}
        </div>
      </>
    ),
    aside: (
      <div className="tabular-nums whitespace-nowrap">
        <div className={cn('text-sm font-semibold', amountTone(acc.totalAmount))}>
          {formatCurrency(acc.totalAmount, activeCurrency, locale)}
        </div>
        {acc.taxes !== 0 && (
          <div className="text-xs text-fg-muted">
            {t('dividends.netAmount')} {formatCurrency(acc.netAmount, activeCurrency, locale)}
          </div>
        )}
      </div>
    ),
  });

  const aside = data ? t('dividends.accountCount', { count: data.byAccount.length }) : undefined;

  return (
    <PageSection title={t('dividends.accountBreakdownTitle')} aside={aside}>
      <ListHeader
        className="md:hidden border-t border-b-0 border-border"
        sticky={false}
        summary={t('list.sort')}
        sort={{
          state: sort,
          options: [
            { value: 'totalAmount', label: t('dividends.grossAmount') },
            { value: 'netAmount', label: t('dividends.netAmount') },
            { value: 'taxes', label: t('dividends.taxes') },
            { value: 'paymentsCount', label: t('dividends.payments') },
            { value: 'name', label: t('dividends.account') },
          ],
        }}
      />
      {data ? (
        <PagedList
          rows={rows}
          columns={columns}
          getRowKey={(acc) => acc.accountUuid}
          renderMobileRow={renderMobileRow}
          sort={sort}
          rowType="aggregate"
          getRowHref={(acc) => accountPath(acc.accountUuid)}
          onRowClick={(acc) => openAccount(acc.accountUuid)}
          getRowAriaLabel={(acc) => acc.name}
          emptyTitle={t('dividends.empty')}
          emptyAction={<ShowMaxEarnings has={(d) => d.byAccount.length > 0} />}
          borderedTop
          compact
        />
      ) : (
        <ListSkeleton className="px-3.5 pb-3.5 md:px-5 md:pb-5" />
      )}
    </PageSection>
  );
}
