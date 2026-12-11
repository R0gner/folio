import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { TransactionItem, TransactionsResponse } from '@/api/types';
import { BookingSheet, type Booking } from '@/components/domain/BookingSheet';
import { RowSheet } from '@/components/ui/DetailSheet';
import { useRowSheet } from '@/hooks/useRowSheet';
import { Page, PageSection } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import type { DataTableColumn } from '@/components/ui/DataTable';
import { PagedList } from '@/components/ui/PagedList';
import { ListSkeleton, QueryState } from '@/components/ui/QueryState';
import { SearchInput } from '@/components/ui/SearchInput';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/Select';
import { SortSelect } from '@/components/ui/SortSelect';
import { TransactionBadge } from '@/components/ui/TransactionBadge';
import { usePagedRows } from '@/hooks/usePagedRows';
import { isOneOf, isString, usePersistentState } from '@/hooks/usePersistentState';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useInfiniteTransactionsQuery } from '@/hooks/useQueries';
import { useScrollRestoration } from '@/hooks/useScrollRestoration';
import { useSortState } from '@/hooks/useSort';
import { formatCurrency, formatDate, formatShares } from '@/lib/format';
import { TRANSACTION_TYPE_FILTERS } from '@/lib/transactionTypes';

const SORT_FIELDS = ['date', 'type', 'security', 'account', 'shares', 'amount'] as const;
type TxSortField = (typeof SORT_FIELDS)[number];

const selectTransactions = (page: TransactionsResponse) => page.transactions;

export function TransactionsPage() {
  const { t } = useTranslation();
  const { currency, locale } = usePortfolio();
  const sheet = useRowSheet<Booking>();
  const [search, setSearch] = usePersistentState('folio.transactions.search', '', { isValid: isString });
  const [selectedType, setSelectedType] = usePersistentState<string>('folio.transactions.type', 'ALL', {
    isValid: isOneOf(TRANSACTION_TYPE_FILTERS),
  });
  const sort = useSortState<TxSortField>({
    fields: SORT_FIELDS,
    initial: 'date',
    ascending: ['security', 'account', 'type'],
    persistKey: 'folio.transactions.sort',
  });

  const txQuery = useInfiniteTransactionsQuery({
    type: selectedType === 'ALL' ? undefined : selectedType,
    search: search.trim() || undefined,
    sortBy: sort.sortBy,
    sortDir: sort.sortDir,
    pageSize: 50,
  });
  const { rows, firstPage, pagination } = usePagedRows(txQuery, selectTransactions);
  const activeCurrency = firstPage?.currency ?? currency;
  useScrollRestoration(Boolean(txQuery.data));

  const columns = useMemo<DataTableColumn<TransactionItem>[]>(
    () => [
      {
        id: 'date',
        header: t('transactions.date'),
        sortKey: 'date',
        cellClassName: 'tabular-nums text-fg-muted whitespace-nowrap',
        cell: (tx) => formatDate(tx.date, locale),
      },
      {
        id: 'type',
        header: t('transactions.type'),
        sortKey: 'type',
        cellClassName: 'whitespace-nowrap',
        cell: (tx) => <TransactionBadge type={tx.type} />,
      },
      {
        id: 'security',
        header: t('transactions.security'),
        sortKey: 'security',
        cellClassName: 'max-w-[260px]',
        cell: (tx) => (
          <>
            {tx.securityName ? (
              <div className="font-medium text-fg truncate">{tx.securityName}</div>
            ) : (
              <span className="text-fg-muted">—</span>
            )}
            {tx.note && <div className="text-xs text-fg-subtle truncate">{tx.note}</div>}
          </>
        ),
      },
      {
        id: 'account',
        header: t('transactions.account'),
        sortKey: 'account',
        cellClassName: 'text-xs text-fg-muted max-w-[180px] truncate',
        cell: (tx) => [tx.portfolioName, tx.accountName].filter(Boolean).join(' · ') || '—',
      },
      {
        id: 'shares',
        header: t('transactions.shares'),
        align: 'right',
        sortKey: 'shares',
        cellClassName: 'tabular-nums text-fg-muted whitespace-nowrap',
        cell: (tx) => (tx.shares !== null && tx.shares !== 0 ? formatShares(tx.shares, locale) : '—'),
      },
      {
        id: 'amount',
        header: t('transactions.amount'),
        align: 'right',
        sortKey: 'amount',
        cellClassName: 'whitespace-nowrap',
        cell: (tx) => (
          <>
            <div className="font-medium tabular-nums text-fg">
              {formatCurrency(tx.amountInReportingCurrency, activeCurrency, locale)}
            </div>
            {(tx.fees > 0 || tx.taxes > 0) && (
              <div className="text-[11px] text-fg-subtle tabular-nums">
                {tx.fees > 0 && `${t('transactions.fees')}: ${formatCurrency(tx.fees, tx.currency, locale)}`}
                {tx.fees > 0 && tx.taxes > 0 && ' · '}
                {tx.taxes > 0 && `${t('transactions.taxes')}: ${formatCurrency(tx.taxes, tx.currency, locale)}`}
              </div>
            )}
          </>
        ),
      },
    ],
    [t, locale, activeCurrency],
  );

  const renderMobileRow = (tx: TransactionItem) => ({
    main: (
      <>
        <div className="flex items-center gap-1.5">
          <TransactionBadge type={tx.type} compact />
          <span className="text-[11px] text-fg-muted tabular-nums">{formatDate(tx.date, locale)}</span>
        </div>
        {tx.securityName && <div className="mt-1 text-sm font-medium text-fg truncate">{tx.securityName}</div>}
        <div className="text-[11px] text-fg-muted truncate mt-0.5">
          {[tx.portfolioName, tx.accountName].filter(Boolean).join(' · ')}
        </div>
      </>
    ),
    aside: (
      <>
        <div className="text-sm font-semibold tabular-nums text-fg">
          {formatCurrency(tx.amountInReportingCurrency, activeCurrency, locale)}
        </div>
        {tx.shares !== null && tx.shares !== 0 && (
          <div className="text-[11px] text-fg-muted tabular-nums">
            {formatShares(tx.shares, locale)} {t('instrument.shares')}
          </div>
        )}
      </>
    ),
  });

  return (
    <Page>
      <PageHeader
        title={t('transactions.title')}
        subtitle={firstPage && t('transactions.count', { count: firstPage.totalCount })}
        actions={
          <div className="flex flex-col gap-2 md:flex-row md:items-center">
            <div className="flex flex-row items-center gap-2">
              <SearchInput
                value={search}
                onValueChange={setSearch}
                label={t('transactions.searchPlaceholder')}
                className="flex-1 sm:w-64"
              />
              <Select value={selectedType} onValueChange={setSelectedType}>
                <SelectTrigger aria-label={t('transactions.type')} className="w-32 sm:w-44 h-10 md:h-9 shrink-0">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {TRANSACTION_TYPE_FILTERS.map((type) => (
                    <SelectItem key={type} value={type}>
                      {type === 'ALL'
                        ? t('transactions.allTypes')
                        : t(`transactions.types.${type}`, { defaultValue: type })}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <SortSelect
              sort={sort}
              options={[
                { value: 'date', label: t('transactions.date') },
                { value: 'amount', label: t('transactions.amount') },
                { value: 'security', label: t('transactions.security') },
                { value: 'type', label: t('transactions.type') },
                { value: 'account', label: t('transactions.account') },
                { value: 'shares', label: t('transactions.shares') },
              ]}
            />
          </div>
        }
      />

      <QueryState query={txQuery} loading={<ListSkeleton rows={4} className="p-3.5 md:p-0" />}>
        {() => (
          <PageSection>
            <PagedList
              rows={rows}
              columns={columns}
              getRowKey={(tx) => tx.uuid}
              renderMobileRow={renderMobileRow}
              sort={sort}
              rowType="event"
              onRowClick={(tx) =>
                sheet.open({ ...tx, reporting: { amount: tx.amountInReportingCurrency, currency: activeCurrency } })
              }
              getRowAriaLabel={(tx) => `${tx.securityName ?? tx.type} ${formatDate(tx.date, locale)}`}
              pagination={pagination}
              emptyTitle={t('transactions.empty')}
            />
          </PageSection>
        )}
      </QueryState>
      <RowSheet sheet={sheet}>
        {(booking, open, close) => <BookingSheet booking={booking} open={open} onClose={close} />}
      </RowSheet>
    </Page>
  );
}
