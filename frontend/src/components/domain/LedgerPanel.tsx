import { useEffect, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { IS_DEMO_MODE } from '@/api/client';
import type { LedgerEntry, LedgerPosition, LedgerResponse } from '@/api/types';
import { EmptyState, ErrorBanner } from '@/components/domain/StateFeedback';
import { Badge } from '@/components/ui/Badge';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { DataTable, type DataTableColumn } from '@/components/ui/DataTable';
import { InfiniteScrollSentinel } from '@/components/ui/InfiniteScrollSentinel';
import { Skeleton } from '@/components/ui/Skeleton';
import { Switch } from '@/components/ui/Switch';
import { TransactionBadge } from '@/components/ui/TransactionBadge';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useHealthQuery, useInfiniteLedgerQuery, usePatchAccountMutation } from '@/hooks/useQueries';
import { cn } from '@/lib/cn';
import { formatCurrency, formatDate, formatPercent, formatShares } from '@/lib/format';

export interface LedgerPanelProps {
  uuid: string;
  /** Nav tab that stays highlighted on the security detail page. */
  fromTab: string;
  /** Called once the statement is loaded, e.g. to set the mobile header title. */
  onLoaded?: (ledger: LedgerResponse) => void;
}

/** Read-only statement of one cash account (bookings + running balance) or depot (positions + bookings). */
export function LedgerPanel({ uuid, fromTab, onLoaded }: LedgerPanelProps) {
  const { t } = useTranslation();
  const { locale } = usePortfolio();
  const query = useInfiniteLedgerQuery(uuid);
  const first = query.data?.pages[0];
  const entries = useMemo(() => query.data?.pages.flatMap((p) => p.entries) ?? [], [query.data]);

  useEffect(() => {
    if (first) onLoaded?.(first);
  }, [first, onLoaded]);

  if (query.isError) {
    return (
      <div className="p-3.5 md:p-0">
        <ErrorBanner
          message={query.error instanceof Error ? query.error.message : undefined}
          onRetry={() => void query.refetch()}
        />
      </div>
    );
  }

  if (!first) {
    return (
      <div className="space-y-3 p-3.5 md:p-0" aria-busy="true">
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-12 w-full" />
      </div>
    );
  }

  const isAccount = first.kind === 'ACCOUNT';

  return (
    <div className="space-y-0 md:space-y-4" aria-label={first.name}>
      <Card bleed className="border-t-0 md:border-t px-3.5 py-4 md:p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0 pt-1">
            <h2 className="text-base md:text-lg font-semibold tracking-tight text-fg truncate">{first.name}</h2>
            {first.retired && <Badge className="shrink-0">{t('accounts.retired')}</Badge>}
          </div>
          <ActiveSwitch uuid={first.uuid} retired={first.retired} />
        </div>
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
            <span>
              · {formatCurrency(first.balanceInReportingCurrency, first.reportingCurrency, locale)}
            </span>
          )}
          {!isAccount && first.referenceAccountName && (
            <span>
              · {t('accounts.referenceAccount')}: {first.referenceAccountName}
            </span>
          )}
        </div>
        {first.note && <p className="mt-2 text-xs text-fg-subtle whitespace-pre-line">{first.note}</p>}
      </Card>

      {!isAccount && <PositionsCard ledger={first} fromTab={fromTab} />}

      <Card bleed className="overflow-hidden mt-3 md:mt-0">
        <CardHeader className="md:pb-3">
          <CardTitle>{t('accounts.bookings')}</CardTitle>
          <span className="text-xs text-fg-muted tabular-nums">
            {t('accounts.bookingsCount', { count: first.totalCount })}
          </span>
        </CardHeader>
        {entries.length === 0 ? (
          <EmptyState title={t('accounts.noBookings')} />
        ) : (
          <EntriesList entries={entries} isAccount={isAccount} fromTab={fromTab} />
        )}
        <InfiniteScrollSentinel
          hasNextPage={query.hasNextPage}
          isFetchingNextPage={query.isFetchingNextPage}
          fetchNextPage={query.fetchNextPage}
        />
      </Card>
    </div>
  );
}

/** Toggles PP's retired flag; hidden when Folio cannot write (read-only or demo). */
function ActiveSwitch({ uuid, retired }: { uuid: string; retired: boolean }) {
  const { t } = useTranslation();
  const { data: health } = useHealthQuery();
  const mutation = usePatchAccountMutation();
  if (IS_DEMO_MODE || !health || health.readOnly) return null;
  return (
    <div className="flex flex-col items-end shrink-0">
      <Switch
        label={t('accounts.active')}
        checked={mutation.isPending ? !mutation.variables.retired : !retired}
        disabled={mutation.isPending}
        onCheckedChange={(active) => mutation.mutate({ uuid, retired: !active })}
      />
      {mutation.isError && (
        <p role="alert" className="text-[11px] text-negative max-w-[180px] text-right break-words">
          {mutation.error instanceof Error ? mutation.error.message : t('common.error')}
        </p>
      )}
    </div>
  );
}

function SecurityLink({ uuid, name, fromTab }: { uuid: string; name: string; fromTab: string }) {
  return (
    <Link
      to={`/securities/${uuid}`}
      state={{ fromTab }}
      className="font-medium text-fg hover:text-accent hover:underline block truncate"
    >
      {name}
    </Link>
  );
}

function PositionsCard({ ledger, fromTab }: { ledger: LedgerResponse; fromTab: string }) {
  const { t } = useTranslation();
  const { locale } = usePortfolio();
  const currency = ledger.reportingCurrency;

  const columns = useMemo<DataTableColumn<LedgerPosition>[]>(
    () => [
      {
        id: 'security',
        header: t('transactions.security'),
        cellClassName: 'max-w-[280px]',
        cell: (p) => (
          <>
            <SecurityLink uuid={p.securityUuid} name={p.name} fromTab={fromTab} />
            {p.isin && <div className="text-[11px] text-fg-subtle">{p.isin}</div>}
          </>
        ),
      },
      {
        id: 'shares',
        header: t('holdings.shares'),
        align: 'right',
        cellClassName: 'tabular-nums text-fg-muted whitespace-nowrap',
        cell: (p) => formatShares(p.shares, locale),
      },
      {
        id: 'price',
        header: t('holdings.price'),
        align: 'right',
        cellClassName: 'tabular-nums text-fg-muted whitespace-nowrap',
        cell: (p) => (
          <>
            <div>{formatCurrency(p.price, p.securityCurrency, locale)}</div>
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
    [t, locale, currency, fromTab],
  );

  return (
    <Card bleed className="overflow-hidden mt-3 md:mt-0">
      <CardHeader className="md:pb-3">
        <CardTitle>{t('accounts.positions')}</CardTitle>
        <span className="text-xs text-fg-muted tabular-nums">
          {t('accounts.positionsCount', { count: ledger.positions.length })}
        </span>
      </CardHeader>
      {ledger.positions.length === 0 ? (
        <EmptyState title={t('accounts.noPositions')} />
      ) : (
        <>
          <DataTable
            className="hidden md:block"
            borderedTop
            compact
            data={ledger.positions}
            columns={columns}
            getRowKey={(p) => p.securityUuid}
          />
          <ul className="md:hidden divide-y divide-border border-t border-border">
            {ledger.positions.map((p) => (
              <li key={p.securityUuid} className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <SecurityLink uuid={p.securityUuid} name={p.name} fromTab={fromTab} />
                  <div className="text-[11px] text-fg-muted tabular-nums">
                    {formatShares(p.shares, locale)} {t('instrument.shares')} ×{' '}
                    {formatCurrency(p.price, p.securityCurrency, locale)}
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-sm font-semibold tabular-nums text-fg">
                    {formatCurrency(p.marketValue, currency, locale)}
                  </div>
                  <div className="text-[11px] tabular-nums text-fg-muted">
                    {formatPercent(p.weight, locale, { isRatio: true, fractionDigits: 1 })}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </Card>
  );
}

function EntriesList({
  entries,
  isAccount,
  fromTab,
}: {
  entries: LedgerEntry[];
  isAccount: boolean;
  fromTab: string;
}) {
  const { t } = useTranslation();
  const { locale } = usePortfolio();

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
        header: t('accounts.details'),
        cellClassName: 'max-w-[260px]',
        cell: (e) => <EntryDetails entry={e} fromTab={fromTab} />,
      },
    ];
    if (!isAccount) {
      cols.push({
        id: 'shares',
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
  }, [t, locale, isAccount, fromTab]);

  return (
    <>
      <DataTable
        className="hidden md:block"
        borderedTop
        compact
        data={entries}
        columns={columns}
        getRowKey={(e) => e.uuid}
      />
      <ul className="md:hidden divide-y divide-border border-t border-border">
        {entries.map((e) => (
          <li key={e.uuid} className="px-3.5 py-2.5 min-h-[52px] flex items-center justify-between gap-2">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <TransactionBadge type={e.type} compact />
                <span className="text-[11px] text-fg-muted tabular-nums">{formatDate(e.date, locale)}</span>
              </div>
              <div className="mt-1 text-sm">
                <EntryDetails entry={e} fromTab={fromTab} />
              </div>
            </div>
            <div className="text-right shrink-0">
              <div className="text-sm font-semibold tabular-nums text-fg">
                {formatCurrency(e.amount, e.currency, locale, { signed: isAccount })}
              </div>
              <div className="text-[11px] text-fg-muted tabular-nums">
                {isAccount
                  ? `${t('accounts.runningBalance')} ${formatCurrency(e.balance, e.currency, locale)}`
                  : `${formatSignedShares(e.shares, locale)} ${t('instrument.shares')}`}
              </div>
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}

/** Security (or, for pure cash bookings, the offset account) plus offset account and note as subline. */
function EntryDetails({ entry, fromTab }: { entry: LedgerEntry; fromTab: string }) {
  const hasSecurity = Boolean(entry.securityUuid && entry.securityName);
  const subline = [hasSecurity ? entry.counterpartyName : null, entry.note].filter(Boolean).join(' · ');
  return (
    <>
      {hasSecurity ? (
        <SecurityLink uuid={entry.securityUuid!} name={entry.securityName!} fromTab={fromTab} />
      ) : (
        <span className={cn('block truncate', entry.counterpartyName ? 'text-fg' : 'text-fg-muted')}>
          {entry.counterpartyName ?? '—'}
        </span>
      )}
      {subline && <div className="text-[11px] text-fg-subtle truncate">{subline}</div>}
    </>
  );
}

function formatSignedShares(shares: number, locale: 'en' | 'de'): string {
  const formatted = formatShares(Math.abs(shares), locale);
  return shares > 0 ? `+${formatted}` : shares < 0 ? `−${formatted}` : formatted;
}
