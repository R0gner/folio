import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Contributor } from '@/api/types';
import { ShowMaxPerformance } from '@/components/domain/ShowMax';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import type { DataTableColumn } from '@/components/ui/DataTable';
import { PagedList } from '@/components/ui/PagedList';
import { ListSkeleton, QueryState } from '@/components/ui/QueryState';
import { useOpenSecurity } from '@/hooks/useAppNavigation';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useContributorsQuery } from '@/hooks/useQueries';
import { securityPath } from '@/lib/routes';
import { cn } from '@/lib/cn';
import { formatCurrency, formatPercent } from '@/lib/format';

const TOP = 5;
const tone = (value: number) => (value > 0 ? 'text-positive' : value < 0 ? 'text-negative' : 'text-fg-muted');

/** The securities that gained and lost most in the selected period; a row opens the security. */
export function Contributors() {
  const { t } = useTranslation();
  const { currency: selectedCurrency, locale } = usePortfolio();
  const query = useContributorsQuery();
  const currency = query.data?.currency ?? selectedCurrency;
  // The report is sorted best first; the losers start with the largest loss.
  const winners = useMemo(() => (query.data?.contributors ?? []).filter((c) => c.gain > 0), [query.data]);
  const losers = useMemo(() => (query.data?.contributors ?? []).filter((c) => c.gain < 0).reverse(), [query.data]);

  return (
    <QueryState
      query={query}
      loading={<ListSkeleton rows={5} className="px-3.5 pb-3.5 md:px-5 md:pb-5" />}
      isEmpty={(d) => d.otherGain === 0 && d.contributors.every((c) => c.gain === 0)}
      emptyTitle={t('performance.contributorsEmpty')}
      emptyAction={<ShowMaxPerformance />}
      errorClassName="p-3.5 md:px-5 md:pb-5 md:pt-0"
    >
      {(data) => (
        <div className={cn('@container transition-opacity duration-150', query.isPlaceholderData && 'opacity-80')}>
          <div className="grid border-t border-border @[44rem]:grid-cols-2 @[44rem]:divide-x @[44rem]:divide-border">
            <ContributorList title={t('performance.winners')} rows={winners} empty={t('performance.noWinners')} currency={currency} />
            <ContributorList
              title={t('performance.losers')}
              rows={losers}
              empty={t('performance.noLosers')}
              currency={currency}
              className="border-t border-border @[44rem]:border-t-0"
            />
          </div>
          {data.otherGain !== 0 && (
            <div className="flex min-h-11 items-center gap-2 border-t border-border px-3.5 py-2 text-sm md:px-5">
              <span className="min-w-0 flex-1 text-fg-muted">{t('performance.otherGain')}</span>
              <span className={cn('font-medium tabular-nums whitespace-nowrap', tone(data.otherGain))}>
                {formatCurrency(data.otherGain, currency, locale, { signed: true })}
              </span>
            </div>
          )}
        </div>
      )}
    </QueryState>
  );
}

/** Securities with their gain, the first five until asked for all; a row opens the security. */
export function ContributorList({
  title,
  rows,
  empty,
  currency,
  detail,
  className,
}: {
  title: string;
  rows: Contributor[];
  empty: string;
  currency: string;
  /** Second line under the name. */
  detail?: (securityUuid: string) => string | undefined;
  className?: string;
}) {
  const { t } = useTranslation();
  const { locale } = usePortfolio();
  const openSecurity = useOpenSecurity();
  const [all, setAll] = useState(false);
  const columns = useMemo<DataTableColumn<Contributor>[]>(
    () => [
      {
        id: 'name',
        header: title,
        fill: true,
        cell: (c) => (
          <>
            <div className="flex min-w-0 items-center gap-1.5">
              <span className="truncate text-sm font-medium text-fg">{c.name}</span>
              {c.closed && <Badge>{t('performance.sold')}</Badge>}
            </div>
            {detail && <div className="truncate text-xs text-fg-muted tabular-nums">{detail(c.securityUuid)}</div>}
          </>
        ),
      },
      {
        id: 'gain',
        header: t('performance.gain'),
        align: 'right',
        cellClassName: 'whitespace-nowrap tabular-nums',
        cell: (c) => (
          <>
            <div className={cn('text-sm font-medium', tone(c.gain))}>
              {formatCurrency(c.gain, currency, locale, { signed: true })}
            </div>
            <div className="text-xs text-fg-muted">{formatPercent(c.ttwror, locale, { isRatio: true, signed: true })}</div>
          </>
        ),
      },
    ],
    [t, title, currency, detail, locale],
  );

  return (
    <section aria-label={title} className={cn('min-w-0', className)}>
      {rows.length === 0 ? (
        <div className="space-y-2 px-3.5 py-3 md:px-5">
          <h3 className="text-xs font-medium text-fg-muted">{title}</h3>
          <p className="text-sm text-fg-muted">{empty}</p>
        </div>
      ) : (
        <PagedList
          rows={all ? rows : rows.slice(0, TOP)}
          columns={columns}
          getRowKey={(c) => c.securityUuid}
          rowType="object"
          getRowHref={(c) => securityPath(c.securityUuid)}
          onRowClick={(c) => openSecurity(c.securityUuid)}
          getRowAriaLabel={(c) => c.name}
          compact
        />
      )}
      {rows.length > TOP && (
        <Button variant="ghost" size="sm" className="mx-1.5 my-1.5 md:mx-3" aria-expanded={all} onClick={() => setAll(!all)}>
          {t(all ? 'performance.showFewer' : 'performance.showAllSecurities', { count: rows.length })}
        </Button>
      )}
    </section>
  );
}
