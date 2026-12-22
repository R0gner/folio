import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { SecurityCost } from '@/api/types';
import { ShowMaxCosts } from '@/components/domain/ShowMax';
import { PageSection } from '@/components/layout/Page';
import type { DataTableColumn } from '@/components/ui/DataTable';
import { ListHeader } from '@/components/ui/ListHeader';
import { PagedList } from '@/components/ui/PagedList';
import { ListSkeleton } from '@/components/ui/QueryState';
import { useOpenSecurity } from '@/hooks/useAppNavigation';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useCostsQuery, usePrefetchSecurity } from '@/hooks/useQueries';
import { byNumber, byText, useSortState, useSortedRows, type Comparator } from '@/hooks/useSort';
import { securityPath } from '@/lib/routes';
import { cn } from '@/lib/cn';
import { formatCurrency, formatDate } from '@/lib/format';

const COST_SEC_FIELDS = ['name', 'count', 'lastDate', 'net'] as const;
type CostSecSortField = (typeof COST_SEC_FIELDS)[number];
const COST_SEC_COMPARATORS: Record<CostSecSortField, Comparator<SecurityCost>> = {
  name: byText((s) => s.name),
  count: byNumber((s) => s.count),
  lastDate: byText((s) => s.lastDate),
  net: byNumber((s) => s.net),
};
const BY_NET_DESC: Comparator<SecurityCost> = (a, b) => b.net - a.net;

function costTone(value: number): string {
  if (value > 0) return 'text-negative';
  if (value < 0) return 'text-positive';
  return 'text-fg';
}

/** Fees or taxes per security: a row opens the security page on its Transactions tab. */
export function CostBySecuritySection({ kind }: { kind: 'fees' | 'taxes' }) {
  const { t } = useTranslation();
  const { currency, locale, dateRange } = usePortfolio();
  const openSecurity = useOpenSecurity();
  const prefetchSecurity = usePrefetchSecurity();
  const query = useCostsQuery(kind, dateRange);
  const data = query.data;
  const activeCurrency = data?.currency ?? currency;
  const hasRefunds = data?.bySecurity.some((s) => s.refunds !== 0) ?? false;

  const sort = useSortState<CostSecSortField>({
    fields: COST_SEC_FIELDS,
    initial: 'net',
    ascending: ['name'],
    persistKey: `folio.costs.${kind}.secSort`,
  });
  const rows = useSortedRows(data?.bySecurity, sort, COST_SEC_COMPARATORS, BY_NET_DESC);

  const columns = useMemo<DataTableColumn<SecurityCost>[]>(() => {
    const cols: DataTableColumn<SecurityCost>[] = [
      {
        id: 'name',
        header: t('dividends.security'),
        sortKey: 'name',
        fill: true,
        cell: (sec) => <div className="font-medium text-fg truncate">{sec.name}</div>,
      },
      {
        id: 'count',
        header: t('costs.entries'),
        align: 'right',
        sortKey: 'count',
        cellClassName: 'tabular-nums text-fg-muted whitespace-nowrap',
        cell: (sec) => sec.count,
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
          cell: (sec) => formatCurrency(sec.paid, activeCurrency, locale),
        },
        {
          id: 'refunds',
          secondary: true,
          header: t('costs.refunds'),
          align: 'right',
          cellClassName: 'tabular-nums text-positive whitespace-nowrap',
          cell: (sec) => (sec.refunds !== 0 ? formatCurrency(sec.refunds, activeCurrency, locale) : '—'),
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
        cell: (sec) => formatDate(sec.lastDate, locale),
      },
      {
        id: 'net',
        header: t('costs.net'),
        align: 'right',
        sortKey: 'net',
        cellClassName: 'whitespace-nowrap font-semibold tabular-nums',
        cell: (sec) => (
          <span className={costTone(sec.net)}>{formatCurrency(sec.net, activeCurrency, locale)}</span>
        ),
      },
    );
    return cols;
  }, [t, locale, activeCurrency, hasRefunds]);

  const renderMobileRow = (sec: SecurityCost) => ({
    main: (
      <>
        <div className="text-sm font-medium text-fg truncate">{sec.name}</div>
        <div className="text-xs text-fg-muted truncate tabular-nums">
          {t('costs.entriesSummary', { count: sec.count })}
          {sec.lastDate ? ` · ${formatDate(sec.lastDate, locale)}` : ''}
        </div>
      </>
    ),
    aside: (
      <div className="tabular-nums whitespace-nowrap">
        <div className={cn('text-sm font-semibold', costTone(sec.net))}>
          {formatCurrency(sec.net, activeCurrency, locale)}
        </div>
        {sec.refunds !== 0 && (
          <div className="text-xs text-positive">
            {t('costs.refunds')} {formatCurrency(sec.refunds, activeCurrency, locale)}
          </div>
        )}
      </div>
    ),
  });

  const aside = data ? t('dividends.securityCount', { count: data.bySecurity.length }) : undefined;
  const emptyTitle = t(kind === 'fees' ? 'costs.feesEmpty' : 'costs.taxesEmpty');

  return (
    <PageSection title={t('dividends.breakdownTitle')} aside={aside}>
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
          getRowHref={(sec) => securityPath(sec.securityUuid, 'transactions')}
          onRowClick={(sec) => openSecurity(sec.securityUuid, 'transactions')}
          prefetchRow={(sec) => prefetchSecurity(sec.securityUuid)}
          getRowAriaLabel={(sec) => sec.name}
          emptyTitle={emptyTitle}
          emptyAction={<ShowMaxCosts kind={kind} has={(d) => d.bySecurity.length > 0} />}
          borderedTop
          compact
        />
      ) : (
        <ListSkeleton className="px-3.5 pb-3.5 md:px-5 md:pb-5" />
      )}
    </PageSection>
  );
}
