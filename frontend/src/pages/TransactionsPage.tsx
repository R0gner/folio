import { useLayoutEffect, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import type { TransactionItem, TransactionsResponse } from '@/api/types';
import { BookingSheet, type Booking } from '@/components/domain/BookingSheet';
import { RowSheet } from '@/components/ui/DetailSheet';
import { useRowSheet } from '@/hooks/useRowSheet';
import { Page, PageSection } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import type { DataTableColumn } from '@/components/ui/DataTable';
import { Notice } from '@/components/ui/Notice';
import { PagedList } from '@/components/ui/PagedList';
import { ListSkeleton, QueryState } from '@/components/ui/QueryState';
import { FilterGroup, ListHeader } from '@/components/ui/ListHeader';
import { TransactionBadge } from '@/components/ui/TransactionBadge';
import { usePagedRows } from '@/hooks/usePagedRows';
import { isString, usePersistentState } from '@/hooks/usePersistentState';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useCsvExportAction } from '@/hooks/useCsvExportAction';
import { useEditActions } from '@/hooks/useEditActions';
import { usePageActions } from '@/hooks/usePageActions';
import { useClientFiltersQuery, useInfiniteTransactionsQuery, useTransactionsTotalQuery } from '@/hooks/useQueries';
import { useSortState } from '@/hooks/useSort';
import { bookingPlace } from '@/lib/bookingPlace';
import { cn } from '@/lib/cn';
import { formatCurrency, formatDate, formatShares } from '@/lib/format';
import { shareCountText } from '@/lib/shareCount';
import { hasPartialShare } from '@/lib/scopeOptions';
import { TRANSACTION_TYPE_FILTERS } from '@/lib/transactionTypes';

const SORT_FIELDS = ['date', 'type', 'security', 'account', 'shares', 'amount'] as const;
type TxSortField = (typeof SORT_FIELDS)[number];

const selectTransactions = (page: TransactionsResponse) => page.transactions;

export function TransactionsPage() {
  const { t } = useTranslation();
  const { currency, locale, filter, depotFilter, categoryFilter } = usePortfolio();
  const { data: clientFilters } = useClientFiltersQuery();
  // With a category the bookings are PP's calculated ones, in which the share is already applied.
  const fullAmounts = categoryFilter.length === 0 && clientFilters && hasPartialShare(depotFilter, clientFilters);
  const sheet = useRowSheet<Booking>();
  const [search, setSearch] = usePersistentState('folio.transactions.search', '', { isValid: isString });
  const [selectedTypes, setSelectedTypes] = usePersistentState<string[]>('folio.transactions.types', [], {
    isValid: (v) => Array.isArray(v) && v.every((x) => (TRANSACTION_TYPE_FILTERS as readonly unknown[]).includes(x)),
  });
  const editActions = useEditActions({ kind: 'transactions' });
  const exportAction = useCsvExportAction({
    kind: 'transactions',
    filter: filter !== 'all' ? filter : undefined,
    type: selectedTypes.length > 0 ? selectedTypes.join(',') : undefined,
    search: search.trim() || undefined,
  });
  const pageActions = useMemo(
    () => (exportAction ? [...editActions, exportAction] : editActions),
    [editActions, exportAction],
  );
  usePageActions(pageActions);
  const sort = useSortState<TxSortField>({
    fields: SORT_FIELDS,
    initial: 'date',
    ascending: ['security', 'account', 'type'],
    persistKey: 'folio.transactions.sort',
  });

  const txQuery = useInfiniteTransactionsQuery({
    type: selectedTypes.length > 0 ? selectedTypes.join(',') : undefined,
    search: search.trim() || undefined,
    sortBy: sort.sortBy,
    sortDir: sort.sortDir,
    pageSize: 50,
  });
  const { rows, firstPage, pagination } = usePagedRows(txQuery, selectTransactions);
  // Another search, filter or order starts at its first booking, not where the list before it was scrolled to.
  const listKey = [search.trim(), selectedTypes.join(), sort.sortBy, sort.sortDir, filter].join('|');
  const shownList = useRef(listKey);
  useLayoutEffect(() => {
    if (shownList.current === listKey) return;
    shownList.current = listKey;
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [listKey]);
  const listFiltered = selectedTypes.length > 0 || search.trim() !== '';
  const total = useTransactionsTotalQuery(listFiltered).data;
  const activeCurrency = firstPage?.currency ?? currency;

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
        fill: true,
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
        secondary: true,
        header: t('transactions.account'),
        sortKey: 'account',
        cellClassName: 'text-xs text-fg-muted max-w-[300px] truncate',
        cell: (tx) => bookingPlace(tx) || '—',
      },
      {
        id: 'shares',
        secondary: true,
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
        {/* Without a security the note says what it was, as in the table. */}
        {(tx.securityName || tx.note) && (
          <div className={cn('mt-1 text-sm truncate', tx.securityName ? 'font-medium text-fg' : 'text-fg-muted')}>{tx.securityName || tx.note}</div>
        )}
        <div className="text-[11px] text-fg-muted truncate mt-0.5">
          {bookingPlace(tx)}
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
            {shareCountText(tx.shares, t, locale)}
          </div>
        )}
      </>
    ),
  });

  return (
    <Page>
      <PageHeader title={t('transactions.title')} />

      <PageSection>
        <ListHeader
          summary={
            firstPage &&
            (listFiltered && total !== undefined && total !== firstPage.totalCount
              ? t('list.ofTotal', { shown: firstPage.totalCount, total })
              : t('transactions.count', { count: firstPage.totalCount }))
          }
          search={{ value: search, onChange: setSearch, placeholder: t('transactions.searchPlaceholder') }}
          sort={{
            state: sort,
            options: [
              { value: 'date', label: t('transactions.date') },
              { value: 'amount', label: t('transactions.amount') },
              { value: 'security', label: t('transactions.security') },
              { value: 'type', label: t('transactions.type') },
              { value: 'account', label: t('transactions.account') },
              { value: 'shares', label: t('transactions.shares') },
            ],
          }}
          filter={{
            activeCount: selectedTypes.length,
            onReset: () => setSelectedTypes([]),
            children: (
              <FilterGroup
                label={t('transactions.type')}
                multiple
                value={selectedTypes}
                onChange={setSelectedTypes}
                chips={TRANSACTION_TYPE_FILTERS.map((type) => ({
                  value: type,
                  label: t(`transactions.types.${type}`, { defaultValue: type }),
                }))}
              />
            ),
          }}
        />
        {fullAmounts && (
          <Notice className="mx-3.5 my-3 md:mx-4">{t('transactions.fullAmounts')}</Notice>
        )}
        <QueryState query={txQuery} loading={<ListSkeleton rows={4} className="p-3.5 md:p-0" />}>
          {() => (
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
              getRowAriaLabel={(tx) =>
                `${tx.securityName ?? t(`transactions.types.${tx.type}`, { defaultValue: tx.type })} ${formatDate(tx.date, locale)}`
              }
              pagination={pagination}
              emptyTitle={t(
                search.trim() || selectedTypes.length > 0 || filter !== 'all' ? 'transactions.empty' : 'transactions.none',
              )}
            />
          )}
        </QueryState>
      </PageSection>
      <RowSheet sheet={sheet}>
        {(booking, open, close) => <BookingSheet booking={booking} open={open} onClose={close} />}
      </RowSheet>
    </Page>
  );
}
