import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { LedgerEntry, LedgerPosition, LedgerResponse } from '@/api/types';
import { AccountHistorySection } from '@/components/domain/AccountHistorySection';
import { BookingSheet, type Booking } from '@/components/domain/BookingSheet';
import { RowSheet } from '@/components/ui/DetailSheet';
import { useRowSheet } from '@/hooks/useRowSheet';
import { PageSection } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge } from '@/components/ui/Badge';
import type { DataTableColumn } from '@/components/ui/DataTable';
import { PagedList } from '@/components/ui/PagedList';
import { ListSkeleton, QueryState } from '@/components/ui/QueryState';
import { TransactionBadge } from '@/components/ui/TransactionBadge';
import { useOpenSecurity } from '@/hooks/useAppNavigation';
import { usePagedRows, type Pagination } from '@/hooks/usePagedRows';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useInfiniteLedgerQuery } from '@/hooks/useQueries';
import { securityPath } from '@/lib/routes';
import { cn } from '@/lib/cn';
import { formatCurrency, formatDate, formatPercent, formatPrice, formatShares, formatSignedShares } from '@/lib/format';
import { shareCountText } from '@/lib/shareCount';

const selectEntries = (page: LedgerResponse) => page.entries;

/** Read-only statement of one cash account (bookings + running balance) or depot (positions + bookings). */
export function LedgerPanel({ uuid }: { uuid: string }) {
  const { t } = useTranslation();
  const { locale } = usePortfolio();
  const query = useInfiniteLedgerQuery(uuid);
  const { rows: entries, firstPage, pagination } = usePagedRows(query, selectEntries);

  return (
    <QueryState
      query={{ ...query, data: firstPage }}
      loading={<ListSkeleton rows={4} className="space-y-3 p-3.5 md:p-0 [&>:first-child]:h-24" />}
    >
      {(first) => {
        const isAccount = first.kind === 'ACCOUNT';
        return (
          <div className="space-y-0 md:space-y-4" aria-label={first.name}>
            <PageSection className="px-3.5 py-4 md:p-5">
              <PageHeader
                variant="pane"
                title={first.name}
                adornment={first.retired && <Badge className="shrink-0">{t('accounts.retired')}</Badge>}
              />
              <div className="mt-3 text-xs font-medium text-fg-muted">
                {isAccount ? t('accounts.balance') : t('accounts.marketValue')}
              </div>
              <div
                className={cn(
                  'text-2xl md:text-3xl font-semibold tracking-tight tabular-nums',
                  first.balance < 0 ? 'text-negative' : 'text-fg',
                )}
              >
                {formatCurrency(first.balance, first.currency, locale)}
              </div>
              <div className="mt-1 text-xs text-fg-muted tabular-nums flex flex-wrap gap-x-2 gap-y-0.5">
                <span>{t('accounts.asOf', { date: formatDate(first.asOf, locale) })}</span>
                {isAccount && first.currency !== first.reportingCurrency && (
                  <span>· {formatCurrency(first.balanceInReportingCurrency, first.reportingCurrency, locale)}</span>
                )}
                {!isAccount && first.referenceAccountName && (
                  <span>
                    · {t('accounts.referenceAccount')}: {first.referenceAccountName}
                  </span>
                )}
              </div>
              {first.note && <p className="mt-2 text-xs text-fg-subtle whitespace-pre-line">{first.note}</p>}
            </PageSection>

            <AccountHistorySection
              uuid={first.uuid}
              kind={first.kind}
              accountCurrency={isAccount ? first.currency : undefined}
            />

            {!isAccount && <PositionsSection ledger={first} />}

            <PageSection
              detached
              title={t('accounts.bookings')}
              aside={t('accounts.bookingsCount', { count: first.totalCount })}
            >
              <EntriesList entries={entries} isAccount={isAccount} pagination={pagination} />
            </PageSection>
          </div>
        );
      }}
    </QueryState>
  );
}

function PositionsSection({ ledger }: { ledger: LedgerResponse }) {
  const { t } = useTranslation();
  const { locale } = usePortfolio();
  const currency = ledger.reportingCurrency;
  const openSecurity = useOpenSecurity();

  const columns = useMemo<DataTableColumn<LedgerPosition>[]>(
    () => [
      {
        id: 'security',
        header: t('transactions.security'),
        fill: true,
        cell: (p) => (
          <>
            <div className="font-medium text-fg truncate">{p.name}</div>
            {p.isin && <div className="text-[11px] text-fg-subtle truncate">{p.isin}</div>}
          </>
        ),
      },
      {
        id: 'shares',
        secondary: true,
        header: t('holdings.shares'),
        align: 'right',
        cellClassName: 'tabular-nums text-fg-muted whitespace-nowrap',
        cell: (p) => formatShares(p.shares, locale),
      },
      {
        id: 'price',
        secondary: true,
        header: t('holdings.price'),
        align: 'right',
        cellClassName: 'tabular-nums text-fg-muted whitespace-nowrap',
        cell: (p) => (
          <>
            <div>{formatPrice(p.price, p.securityCurrency, locale)}</div>
            {p.priceDate && <div className="text-[11px] text-fg-subtle">{formatDate(p.priceDate, locale)}</div>}
          </>
        ),
      },
      {
        id: 'value',
        header: t('holdings.marketValue'),
        align: 'right',
        cellClassName: 'tabular-nums font-medium text-fg whitespace-nowrap',
        cell: (p) => formatCurrency(p.marketValue, currency, locale),
      },
      {
        id: 'weight',
        header: t('holdings.weight'),
        align: 'right',
        cellClassName: 'tabular-nums text-fg-muted whitespace-nowrap',
        cell: (p) => formatPercent(p.weight, locale, { isRatio: true, fractionDigits: 1 }),
      },
    ],
    [t, locale, currency],
  );

  return (
    <PageSection
      detached
      title={t('accounts.positions')}
      aside={t('accounts.positionsCount', { count: ledger.positions.length })}
    >
      <PagedList
        rows={ledger.positions}
        columns={columns}
        getRowKey={(p) => p.securityUuid}
        rowType="object"
        getRowHref={(p) => securityPath(p.securityUuid)}
        onRowClick={(p) => openSecurity(p.securityUuid)}
        getRowAriaLabel={(p) => p.name}
        compact
        borderedTop
        emptyTitle={t('accounts.noPositions')}
        renderMobileRow={(p) => ({
          main: (
            <>
              <div className="text-sm font-medium text-fg truncate">{p.name}</div>
              <div className="text-[11px] text-fg-muted tabular-nums">
                {shareCountText(p.shares, t, locale)} ×{' '}
                {formatPrice(p.price, p.securityCurrency, locale)}
              </div>
            </>
          ),
          aside: (
            <>
              <div className="text-sm font-semibold tabular-nums text-fg">
                {formatCurrency(p.marketValue, currency, locale)}
              </div>
              <div className="text-[11px] tabular-nums text-fg-muted">
                {formatPercent(p.weight, locale, { isRatio: true, fractionDigits: 1 })}
              </div>
            </>
          ),
        })}
      />
    </PageSection>
  );
}

function EntriesList({
  entries,
  isAccount,
  pagination,
}: {
  entries: LedgerEntry[];
  isAccount: boolean;
  pagination: Pagination;
}) {
  const { t } = useTranslation();
  const { locale } = usePortfolio();
  const sheet = useRowSheet<Booking>();

  const columns = useMemo<DataTableColumn<LedgerEntry>[]>(() => {
    const cols: DataTableColumn<LedgerEntry>[] = [
      {
        id: 'date',
        header: t('transactions.date'),
        cellClassName: 'tabular-nums text-fg-muted whitespace-nowrap',
        cell: (e) => formatDate(e.date, locale),
      },
      {
        id: 'type',
        header: t('transactions.type'),
        cellClassName: 'whitespace-nowrap',
        cell: (e) => <TransactionBadge type={e.type} />,
      },
      {
        id: 'details',
        secondary: true,
        header: t('accounts.details'),
        fill: true,
        cell: (e) => <EntryDetails entry={e} />,
      },
    ];
    if (!isAccount) {
      cols.push({
        id: 'shares',
        secondary: true,
        header: t('transactions.shares'),
        align: 'right',
        cellClassName: 'tabular-nums text-fg-muted whitespace-nowrap',
        cell: (e) => formatSignedShares(e.shares, locale),
      });
    }
    cols.push({
      id: 'amount',
      header: t('accounts.value'),
      align: 'right',
      cellClassName: 'tabular-nums font-medium text-fg whitespace-nowrap',
      cell: (e) => formatCurrency(e.amount, e.currency, locale, { signed: isAccount }),
    });
    if (isAccount) {
      cols.push({
        id: 'balance',
        header: t('accounts.runningBalance'),
        align: 'right',
        cellClassName: 'tabular-nums text-fg-muted whitespace-nowrap',
        cell: (e) => formatCurrency(e.balance, e.currency, locale),
      });
    }
    return cols;
  }, [t, locale, isAccount]);

  return (
    <>
      <PagedList
        rows={entries}
        columns={columns}
        getRowKey={(e) => e.uuid}
        rowType="event"
        onRowClick={(e) => sheet.open({ ...e, shares: isAccount ? null : e.shares })}
        getRowAriaLabel={(e) => `${e.securityName ?? e.counterpartyName ?? t(`transactions.types.${e.type}`, { defaultValue: e.type })} ${formatDate(e.date, locale)}`}
        compact
        borderedTop
        pagination={pagination}
        emptyTitle={t('accounts.noBookings')}
        renderMobileRow={(e) => ({
          main: (
            <>
              <div className="flex items-center gap-1.5">
                <TransactionBadge type={e.type} compact />
                <span className="text-[11px] text-fg-muted tabular-nums">{formatDate(e.date, locale)}</span>
              </div>
              <div className="mt-1 text-sm">
                <EntryDetails entry={e} />
              </div>
            </>
          ),
          aside: (
            <>
              <div className="text-sm font-semibold tabular-nums text-fg">
                {formatCurrency(e.amount, e.currency, locale, { signed: isAccount })}
              </div>
              <div className="text-[11px] text-fg-muted tabular-nums">
                {isAccount
                  ? `${t('accounts.runningBalance')} ${formatCurrency(e.balance, e.currency, locale)}`
                  : shareCountText(e.shares, t, locale, { signed: true })}
              </div>
            </>
          ),
        })}
      />
      <RowSheet sheet={sheet}>
        {(booking, open, close) => <BookingSheet booking={booking} open={open} onClose={close} />}
      </RowSheet>
    </>
  );
}

/** Security (or, for pure cash bookings, the offset account) plus offset account and note as subline. */
function EntryDetails({ entry }: { entry: LedgerEntry }) {
  const subline = [entry.securityUuid ? entry.counterpartyName : null, entry.note].filter(Boolean).join(' · ');
  return (
    <>
      {entry.securityUuid && entry.securityName ? (
        <span className="block truncate font-medium text-fg">{entry.securityName}</span>
      ) : (
        <span className={cn('block truncate', entry.counterpartyName ? 'text-fg' : 'text-fg-muted')}>
          {entry.counterpartyName ?? '—'}
        </span>
      )}
      {subline && <div className="text-[11px] text-fg-subtle truncate">{subline}</div>}
    </>
  );
}
