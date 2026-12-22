import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { AccountCost } from '@/api/types';
import { ShowMaxCosts } from '@/components/domain/ShowMax';
import { PageSection } from '@/components/layout/Page';
import type { DataTableColumn } from '@/components/ui/DataTable';
import { ListHeader } from '@/components/ui/ListHeader';
import { PagedList } from '@/components/ui/PagedList';
import { ListSkeleton } from '@/components/ui/QueryState';
import { useOpenAccount } from '@/hooks/useAppNavigation';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useCostsQuery } from '@/hooks/useQueries';
import { byNumber, byText, useSortState, useSortedRows, type Comparator } from '@/hooks/useSort';
import { accountPath } from '@/lib/routes';
import { cn } from '@/lib/cn';
import { formatCurrency, formatDate } from '@/lib/format';

const COST_ACC_FIELDS = ['name', 'count', 'lastDate', 'net'] as const;
type CostAccSortField = (typeof COST_ACC_FIELDS)[number];
const COST_ACC_COMPARATORS: Record<CostAccSortField, Comparator<AccountCost>> = {
  name: byText((a) => a.name),
  count: byNumber((a) => a.count),
  lastDate: byText((a) => a.lastDate),
  net: byNumber((a) => a.net),
};
const BY_NET_DESC: Comparator<AccountCost> = (a, b) => b.net - a.net;

function costTone(value: number): string {
  if (value > 0) return 'text-negative';
  if (value < 0) return 'text-positive';
  return 'text-fg';
}

/** Fees or taxes per cash account or depot: a row opens its detail page. */
export function CostByAccountSection({ kind }: { kind: 'fees' | 'taxes' }) {
  const { t } = useTranslation();
  const { currency, locale, dateRange } = usePortfolio();
  const openAccount = useOpenAccount();
  const query = useCostsQuery(kind, dateRange);
  const data = query.data;
  const activeCurrency = data?.currency ?? currency;
  const hasRefunds = data?.byAccount.some((a) => a.refunds !== 0) ?? false;

  const sort = useSortState<CostAccSortField>({
    fields: COST_ACC_FIELDS,
    initial: 'net',
    ascending: ['name'],
    persistKey: `folio.costs.${kind}.accSort`,
  });
  const rows = useSortedRows(data?.byAccount, sort, COST_ACC_COMPARATORS, BY_NET_DESC);

  const columns = useMemo<DataTableColumn<AccountCost>[]>(() => {
    const cols: DataTableColumn<AccountCost>[] = [
      {
        id: 'name',
        header: t('costs.accountOrDepot'),
        sortKey: 'name',
        fill: true,
        cell: (acc) => <div className="font-medium text-fg truncate">{acc.name}</div>,
      },
      {
        id: 'count',
        header: t('costs.entries'),
        align: 'right',
        sortKey: 'count',
        cellClassName: 'tabular-nums text-fg-muted whitespace-nowrap',
        cell: (acc) => acc.count,
      },
    ];
    if (hasRefunds) {
      cols.push(
        {
          id: 'paid',
          secondary: true,
          header: t('costs.paid'),
          align: 'right',
          cellClassName: 'tabular-nums text-fg-muted whitespace-nowrap',
          cell: (acc) => formatCurrency(acc.paid, activeCurrency, locale),
        },
        {
          id: 'refunds',
          secondary: true,
          header: t('costs.refunds'),
          align: 'right',
          cellClassName: 'tabular-nums text-positive whitespace-nowrap',
          cell: (acc) => (acc.refunds !== 0 ? formatCurrency(acc.refunds, activeCurrency, locale) : '—'),
        },
      );
    }
    cols.push(
      {
        id: 'lastDate',
        secondary: true,
        header: t('costs.lastEntry'),
        align: 'right',
        sortKey: 'lastDate',
        cellClassName: 'tabular-nums text-fg-muted whitespace-nowrap',
        cell: (acc) => formatDate(acc.lastDate, locale),
      },
      {
        id: 'net',
        header: t('costs.net'),
        align: 'right',
        sortKey: 'net',
        cellClassName: 'whitespace-nowrap font-semibold tabular-nums',
        cell: (acc) => (
          <span className={costTone(acc.net)}>{formatCurrency(acc.net, activeCurrency, locale)}</span>
        ),
      },
    );
    return cols;
  }, [t, locale, activeCurrency, hasRefunds]);

  const renderMobileRow = (acc: AccountCost) => ({
    main: (
      <>
        <div className="text-sm font-medium text-fg truncate">{acc.name}</div>
        <div className="text-xs text-fg-muted truncate tabular-nums">
          {t('costs.entriesSummary', { count: acc.count })}
          {acc.lastDate ? ` · ${formatDate(acc.lastDate, locale)}` : ''}
        </div>
      </>
    ),
    aside: (
      <div className="tabular-nums whitespace-nowrap">
        <div className={cn('text-sm font-semibold', costTone(acc.net))}>
          {formatCurrency(acc.net, activeCurrency, locale)}
        </div>
        {acc.refunds !== 0 && (
          <div className="text-xs text-positive">
            {t('costs.refunds')} {formatCurrency(acc.refunds, activeCurrency, locale)}
          </div>
        )}
      </div>
    ),
  });

  const emptyTitle = t(kind === 'fees' ? 'costs.feesEmpty' : 'costs.taxesEmpty');

  return (
    <PageSection title={t('costs.accountBreakdownTitle')}>
      <ListHeader
        className="md:hidden border-t border-b-0 border-border"
        sticky={false}
        summary={t('list.sort')}
        sort={{
          state: sort,
          options: [
            { value: 'net', label: t('costs.net') },
            { value: 'count', label: t('costs.entries') },
            { value: 'lastDate', label: t('costs.lastEntry') },
            { value: 'name', label: t('costs.accountOrDepot') },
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
          emptyTitle={emptyTitle}
          emptyAction={<ShowMaxCosts kind={kind} has={(d) => d.byAccount.length > 0} />}
          borderedTop
          compact
        />
      ) : (
        <ListSkeleton className="px-3.5 pb-3.5 md:px-5 md:pb-5" />
      )}
    </PageSection>
  );
}
