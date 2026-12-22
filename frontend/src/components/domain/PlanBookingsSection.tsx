import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { TransactionItem, TransactionsResponse } from '@/api/types';
import { BookingSheet, type Booking } from '@/components/domain/BookingSheet';
import { PageSection } from '@/components/layout/Page';
import type { DataTableColumn } from '@/components/ui/DataTable';
import { RowSheet } from '@/components/ui/DetailSheet';
import { PagedList } from '@/components/ui/PagedList';
import { ListSkeleton, QueryState } from '@/components/ui/QueryState';
import { TransactionBadge } from '@/components/ui/TransactionBadge';
import { usePagedRows } from '@/hooks/usePagedRows';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useInfiniteTransactionsQuery } from '@/hooks/useQueries';
import { useRowSheet } from '@/hooks/useRowSheet';
import { formatCurrency, formatDate, formatPrice, formatShares } from '@/lib/format';
import { shareCountText } from '@/lib/shareCount';

const selectTransactions = (page: TransactionsResponse) => page.transactions;

/** Everything a savings plan has booked, newest first. */
export function PlanBookingsSection({ plan }: { plan: string }) {
  const { t } = useTranslation();
  const { locale } = usePortfolio();
  const sheet = useRowSheet<Booking>();
  const query = useInfiniteTransactionsQuery({ plan });
  const { rows, firstPage, pagination } = usePagedRows(query, selectTransactions);
  const reportingCurrency = firstPage?.currency;

  const columns = useMemo<DataTableColumn<TransactionItem>[]>(
    () => [
      {
        id: 'date',
        header: t('transactions.date'),
        cellClassName: 'tabular-nums text-fg-muted whitespace-nowrap',
        cell: (tx) => formatDate(tx.date, locale),
      },
      { id: 'type', header: t('transactions.type'), fill: true, cell: (tx) => <TransactionBadge type={tx.type} /> },
      {
        id: 'shares',
        header: t('transactions.shares'),
        align: 'right',
        cellClassName: 'tabular-nums whitespace-nowrap',
        cell: (tx) => (tx.shares ? formatShares(tx.shares, locale) : '—'),
      },
      {
        id: 'price',
        header: t('sheet.price'),
        align: 'right',
        cellClassName: 'tabular-nums whitespace-nowrap',
        cell: (tx) => (tx.paidPrice ? formatPrice(tx.paidPrice, tx.paidPriceCurrency, locale) : '—'),
      },
      {
        id: 'amount',
        header: t('transactions.amount'),
        align: 'right',
        cellClassName: 'tabular-nums font-medium whitespace-nowrap',
        cell: (tx) => formatCurrency(tx.amount, tx.currency, locale),
      },
    ],
    [t, locale],
  );

  return (
    <PageSection detached title={t('plans.bookings')} aside={firstPage && t('transactions.count', { count: firstPage.totalCount })}>
      <QueryState query={query} loading={<ListSkeleton rows={4} className="px-3.5 pb-3.5 md:px-5" />}>
        {() => (
          <PagedList
            rows={rows}
            columns={columns}
            rowType="event"
            getRowKey={(tx) => tx.uuid}
            onRowClick={(tx) =>
              sheet.open({
                ...tx,
                reporting: reportingCurrency ? { amount: tx.amountInReportingCurrency, currency: reportingCurrency } : undefined,
              })
            }
            getRowAriaLabel={(tx) => `${t(`transactions.types.${tx.type}`, { defaultValue: tx.type })} ${formatDate(tx.date, locale)}`}
            pagination={pagination}
            borderedTop
            emptyTitle={t('plans.noBookings')}
            renderMobileRow={(tx) => ({
              main: (
                <div className="flex items-center gap-1.5">
                  <TransactionBadge type={tx.type} compact />
                  <span className="text-[11px] text-fg-muted tabular-nums">{formatDate(tx.date, locale)}</span>
                </div>
              ),
              aside: (
                <>
                  <div className="text-sm font-semibold tabular-nums text-fg">{formatCurrency(tx.amount, tx.currency, locale)}</div>
                  {tx.shares ? <div className="text-[11px] text-fg-muted tabular-nums">{shareCountText(tx.shares, t, locale)}</div> : null}
                </>
              ),
            })}
          />
        )}
      </QueryState>
      <RowSheet sheet={sheet}>
        {(booking, open, close) => <BookingSheet booking={booking} open={open} onClose={close} />}
      </RowSheet>
    </PageSection>
  );
}
