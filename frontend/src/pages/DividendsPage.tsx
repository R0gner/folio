import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, ArrowUpRight, ChevronRight, Coins, ExternalLink, Receipt, Wallet } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { DividendBySecurity, DividendPayment, DividendsResponse } from '@/api/types';
import { DividendBarChart } from '@/components/charts/DividendBarChart';
import { KpiCard } from '@/components/domain/KpiCard';
import { SecurityLink } from '@/components/domain/SecurityLink';
import { TimeframeBar } from '@/components/domain/TimeframeBar';
import { Page, PageSection } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/Button';
import { CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import type { DataTableColumn } from '@/components/ui/DataTable';
import { PagedList } from '@/components/ui/PagedList';
import { EmptyState, ListSkeleton, QueryError, QueryState } from '@/components/ui/QueryState';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { Skeleton } from '@/components/ui/Skeleton';
import { useBack, useBarTitle, useSecurityLinkProps } from '@/hooks/useAppNavigation';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useDividendsQuery } from '@/hooks/useQueries';
import { saveRouteScroll, useScrollRestoration } from '@/hooks/useScrollRestoration';
import { byNumber, byText, useSortState, useSortedRows, type Comparator } from '@/hooks/useSort';
import { formatCurrency, formatDate, formatShares } from '@/lib/format';

const BREAKDOWN_FIELDS = ['name', 'paymentsCount', 'lastPaymentDate', 'totalAmount'] as const;
type BreakdownSortField = (typeof BREAKDOWN_FIELDS)[number];
const BREAKDOWN_COMPARATORS: Record<BreakdownSortField, Comparator<DividendBySecurity>> = {
  name: byText((s) => s.name),
  paymentsCount: byNumber((s) => s.paymentsCount),
  lastPaymentDate: byText((s) => s.lastPaymentDate),
  totalAmount: byNumber((s) => s.totalAmount),
};
const BY_TOTAL_DESC: Comparator<DividendBySecurity> = (a, b) => b.totalAmount - a.totalAmount;

const PAYOUT_FIELDS = ['date', 'accountName', 'shares', 'grossAmount', 'taxes', 'netAmount'] as const;
type PayoutSortField = (typeof PAYOUT_FIELDS)[number];
const PAYOUT_COMPARATORS: Record<PayoutSortField, Comparator<DividendPayment>> = {
  date: byText((p) => p.date),
  accountName: byText((p) => p.accountName),
  shares: byNumber((p) => p.shares),
  grossAmount: byNumber((p) => p.grossAmount),
  taxes: byNumber((p) => p.taxes),
  netAmount: byNumber((p) => p.netAmount),
};
const BY_DATE_DESC: Comparator<DividendPayment> = (a, b) => b.date.localeCompare(a.date);

export function DividendsPage() {
  const { uuid: selectedUuid } = useParams<{ uuid?: string }>();
  const { t } = useTranslation();
  const { currency, locale, dateRange } = usePortfolio();
  const [groupMode, setGroupMode] = useState<'monthly' | 'annual'>('monthly');

  const dividendsQuery = useDividendsQuery(dateRange);
  const data = dividendsQuery.data;
  const activeCurrency = data?.currency ?? currency;
  useScrollRestoration(Boolean(data) && !selectedUuid);

  const isInitialLoading = !data && dividendsQuery.isPending;
  const hasInterest = (data?.totalInterest ?? 0) > 0;

  return (
    <Page>
      {/* Header, KPIs and chart; on phones the per-security sub-view replaces them */}
      <div className={selectedUuid ? 'hidden md:block space-y-5' : 'space-y-0 md:space-y-5'}>
        <PageHeader title={t('dividends.title')} actions={<TimeframeBar className="w-full md:w-auto" />} />

        {dividendsQuery.isError ? (
          <QueryError query={dividendsQuery} />
        ) : (
          <>
            <section
              aria-label={t('dividends.title')}
              className="grid grid-cols-2 sm:grid-cols-3 gap-px bg-border border-b border-border md:bg-transparent md:border-none md:gap-4"
            >
              <KpiCard
                label={t('dividends.totalDividends')}
                value={formatCurrency(data?.totalDividends, activeCurrency, locale)}
                subValue={
                  hasInterest
                    ? `${t('dividends.interestLabel')} ${formatCurrency(data?.totalInterest, activeCurrency, locale)}`
                    : undefined
                }
                trend="positive"
                icon={<Coins className="h-4 w-4" />}
                loading={isInitialLoading}
                className="col-span-2 sm:col-span-1"
              />
              <KpiCard
                label={t('dividends.totalTaxes')}
                value={formatCurrency(data?.totalTaxes, activeCurrency, locale)}
                icon={<Receipt className="h-4 w-4" />}
                loading={isInitialLoading}
              />
              <KpiCard
                label={t('dividends.netDividends')}
                value={formatCurrency(data?.netEarnings, activeCurrency, locale)}
                trend={data && data.netEarnings > 0 ? 'positive' : 'neutral'}
                icon={<Wallet className="h-4 w-4" />}
                loading={isInitialLoading}
              />
            </section>

            <PageSection className="overflow-visible">
              <CardHeader>
                <div className="flex flex-wrap items-center gap-3">
                  <CardTitle>{t('dividends.chartTitle')}</CardTitle>
                  <div className="flex items-center gap-3 text-xs text-fg-muted">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-full bg-positive" aria-hidden="true" />
                      {t('dividends.dividendsLabel')}
                    </span>
                    {hasInterest && (
                      <span className="inline-flex items-center gap-1.5">
                        <span className="h-2.5 w-2.5 rounded-full bg-accent" aria-hidden="true" />
                        {t('dividends.interestLabel')}
                      </span>
                    )}
                  </div>
                </div>
                <SegmentedControl
                  value={groupMode}
                  onValueChange={setGroupMode}
                  ariaLabel={t('dividends.chartTitle')}
                  options={[
                    { value: 'monthly', label: t('dividends.monthly') },
                    { value: 'annual', label: t('dividends.annual') },
                  ]}
                />
              </CardHeader>
              <CardContent
                className={`px-1 pb-2.5 md:px-4 md:pb-4 transition-opacity duration-150 ${
                  dividendsQuery.isPlaceholderData ? 'opacity-80' : 'opacity-100'
                }`}
              >
                <QueryState
                  query={dividendsQuery}
                  loading={<Skeleton className="h-[260px] w-full mx-2 md:mx-0" />}
                  isEmpty={(d) => d.byMonth.length === 0 && d.byYear.length === 0}
                  emptyTitle={t('dividends.empty')}
                >
                  {(d) => (
                    <DividendBarChart
                      mode={groupMode}
                      byMonth={d.byMonth}
                      byYear={d.byYear}
                      currency={activeCurrency}
                      className="h-[250px] sm:h-[300px]"
                    />
                  )}
                </QueryState>
              </CardContent>
            </PageSection>
          </>
        )}
      </div>

      {!dividendsQuery.isError &&
        (selectedUuid ? (
          <SecurityPayouts data={data} uuid={selectedUuid} currency={activeCurrency} loading={isInitialLoading} />
        ) : (
          <Breakdown data={data} currency={activeCurrency} />
        ))}
    </Page>
  );
}

/** Dividends per security; a row opens that security's payouts in place (`/dividends/:uuid`). */
function Breakdown({ data, currency }: { data: DividendsResponse | undefined; currency: string }) {
  const { t } = useTranslation();
  const { locale } = usePortfolio();
  const navigate = useNavigate();
  const sort = useSortState<BreakdownSortField>({
    fields: BREAKDOWN_FIELDS,
    initial: 'totalAmount',
    ascending: ['name'],
  });
  const rows = useSortedRows(data?.bySecurity, sort, BREAKDOWN_COMPARATORS, BY_TOTAL_DESC);

  const openPayouts = (uuid: string) => {
    saveRouteScroll('/dividends');
    navigate(`/dividends/${uuid}`);
  };

  const columns = useMemo<DataTableColumn<DividendBySecurity>[]>(
    () => [
      {
        id: 'name',
        header: t('dividends.security'),
        sortKey: 'name',
        cellClassName: 'max-w-[320px]',
        cell: (sec) => (
          <SecurityLink
            uuid={sec.securityUuid}
            className="folio-link-hover underline-offset-4 inline-flex items-center gap-1 max-w-full group/link cursor-pointer"
          >
            <span className="truncate">{sec.name}</span>
            <ArrowUpRight
              className="folio-link-icon w-3.5 h-3.5 shrink-0 text-fg-muted group-hover/link:text-accent transition-colors"
              aria-hidden="true"
            />
          </SecurityLink>
        ),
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
        cellClassName: 'whitespace-nowrap',
        cell: (sec) => (
          <div className="inline-flex items-center justify-end gap-1.5">
            <span className="font-semibold tabular-nums text-positive">
              {formatCurrency(sec.totalAmount, currency, locale)}
            </span>
            <ChevronRight className="h-4 w-4 text-fg-subtle shrink-0" aria-hidden="true" />
          </div>
        ),
      },
    ],
    [t, locale, currency],
  );

  const renderMobileRow = (sec: DividendBySecurity) => ({
    main: (
      <>
        <div className="text-sm font-medium text-fg truncate">{sec.name}</div>
        <div className="text-xs text-fg-muted truncate tabular-nums">
          {sec.paymentsCount} {t('dividends.payments')}
          {sec.lastPaymentDate ? ` · ${formatDate(sec.lastPaymentDate, locale)}` : ''}
        </div>
      </>
    ),
    aside: (
      <div className="flex items-center gap-1.5">
        <span className="text-sm font-semibold tabular-nums text-positive whitespace-nowrap">
          {formatCurrency(sec.totalAmount, currency, locale)}
        </span>
        <SecurityLink
          uuid={sec.securityUuid}
          aria-label={`${t('dividends.viewSecurity')}: ${sec.name}`}
          title={t('dividends.viewSecurity')}
          className="folio-link-hover inline-flex items-center justify-center min-w-[36px] min-h-[36px] rounded-lg text-fg-muted hover:text-accent hover:bg-surface-hover hover:no-underline active:bg-surface-hover transition-colors"
        >
          <ArrowUpRight className="folio-link-icon h-4 w-4" aria-hidden="true" />
        </SecurityLink>
      </div>
    ),
  });

  return (
    <PageSection title={t('dividends.breakdownTitle')}>
      {data ? (
        <PagedList
          rows={rows}
          columns={columns}
          getRowKey={(sec) => sec.securityUuid}
          renderMobileRow={renderMobileRow}
          sort={sort}
          onRowClick={(sec) => openPayouts(sec.securityUuid)}
          getRowAriaLabel={(sec) => sec.name}
          rowRole="button"
          emptyTitle={t('dividends.empty')}
          compact
          borderedTop
        />
      ) : (
        <ListSkeleton className="px-3.5 pb-3.5 md:px-5 md:pb-5" />
      )}
    </PageSection>
  );
}

/**
 * In-place payouts of one security. Not a page of its own: on phones the shell bar shows the
 * security name (no large title), on desktop a back button sits in the card header (AGENTS.md).
 */
function SecurityPayouts({
  data,
  uuid,
  currency,
  loading,
}: {
  data: DividendsResponse | undefined;
  uuid: string;
  currency: string;
  loading: boolean;
}) {
  const { t } = useTranslation();
  const { locale } = usePortfolio();
  const back = useBack();
  const linkProps = useSecurityLinkProps();
  const securityLink = (id: string) => {
    const { to, state, onNavigate } = linkProps(id);
    return { to, state, onClick: onNavigate };
  };
  const security = data?.bySecurity.find((s) => s.securityUuid === uuid) ?? null;
  const payments = useMemo(() => (data?.payments ?? []).filter((p) => p.securityUuid === uuid), [data, uuid]);
  const sort = useSortState<PayoutSortField>({ fields: PAYOUT_FIELDS, initial: 'date', ascending: ['accountName'] });
  const rows = useSortedRows(payments, sort, PAYOUT_COMPARATORS, BY_DATE_DESC);

  useBarTitle(security?.name ?? null);
  useEffect(() => {
    if (window.innerWidth < 768) window.scrollTo({ top: 0, behavior: 'instant' });
  }, [uuid]);

  const columns = useMemo<DataTableColumn<DividendPayment>[]>(
    () => [
      {
        id: 'date',
        header: t('transactions.date'),
        sortKey: 'date',
        cellClassName: 'tabular-nums text-fg-muted whitespace-nowrap',
        cell: (p) => formatDate(p.date, locale),
      },
      {
        id: 'accountName',
        header: t('transactions.account'),
        sortKey: 'accountName',
        cellClassName: 'text-xs text-fg-muted max-w-[200px] truncate',
        cell: (p) => p.accountName || '—',
      },
      {
        id: 'shares',
        header: t('transactions.shares'),
        align: 'right',
        sortKey: 'shares',
        cellClassName: 'tabular-nums text-fg-muted whitespace-nowrap',
        cell: (p) => (p.shares !== null && p.shares !== 0 ? formatShares(p.shares, locale) : '—'),
      },
      {
        id: 'grossAmount',
        header: t('dividends.grossAmount'),
        align: 'right',
        sortKey: 'grossAmount',
        cellClassName: 'tabular-nums text-fg whitespace-nowrap',
        cell: (p) => formatCurrency(p.grossAmount, p.currency, locale),
      },
      {
        id: 'taxes',
        header: t('dividends.taxes'),
        align: 'right',
        sortKey: 'taxes',
        cellClassName: 'tabular-nums text-fg-muted whitespace-nowrap',
        cell: (p) => (p.taxes > 0 ? formatCurrency(p.taxes, p.currency, locale) : '—'),
      },
      {
        id: 'netAmount',
        header: t('dividends.netAmount'),
        align: 'right',
        sortKey: 'netAmount',
        cellClassName: 'font-semibold tabular-nums text-positive whitespace-nowrap',
        cell: (p) => formatCurrency(p.netAmount, p.currency, locale),
      },
    ],
    [t, locale],
  );

  return (
    <PageSection>
      <CardHeader className="border-b border-border pb-3">
        <div className="flex items-center gap-2 min-w-0">
          <Button variant="ghost" size="sm" onClick={back} className="hidden md:inline-flex -ml-2 h-8 shrink-0">
            <ArrowLeft className="h-4 w-4" />
            {t('controls.back')}
          </Button>
          <div className="min-w-0">
            {security ? (
              <SecurityLink
                uuid={security.securityUuid}
                className="hidden md:inline-flex items-center gap-1.5 text-sm font-semibold"
              >
                <span className="truncate">{security.name}</span>
                <ExternalLink className="h-3.5 w-3.5 shrink-0 opacity-70" aria-hidden="true" />
              </SecurityLink>
            ) : (
              <CardTitle>{t('dividends.payments')}</CardTitle>
            )}
            <div className="text-xs text-fg-muted tabular-nums">
              {rows.length} {t('dividends.payments')}
              {security ? ` · ${formatCurrency(security.totalAmount, currency, locale)}` : ''}
            </div>
          </div>
        </div>
        {security && (
          <Button variant="secondary" size="sm" asChild className="md:hidden shrink-0">
            <Link {...securityLink(security.securityUuid)}>
              {t('dividends.viewSecurity')}
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </Button>
        )}
      </CardHeader>

      {loading ? (
        <ListSkeleton rows={2} rowClassName="h-10" className="p-3.5 md:p-5" />
      ) : rows.length === 0 ? (
        <EmptyState title={t('dividends.empty')} />
      ) : (
        <PagedList
          rows={rows}
          columns={columns}
          getRowKey={(p) => p.uuid}
          sort={sort}
          compact
          renderMobileRow={(p) => ({
            main: (
              <>
                <div className="text-sm font-medium text-fg tabular-nums">{formatDate(p.date, locale)}</div>
                <div className="text-xs text-fg-muted truncate mt-0.5 tabular-nums">
                  {[
                    p.accountName,
                    p.shares !== null && p.shares !== 0
                      ? `${formatShares(p.shares, locale)} ${t('instrument.shares')}`
                      : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </div>
              </>
            ),
            aside: (
              <>
                <div className="font-semibold tabular-nums text-positive">
                  {formatCurrency(p.netAmount, p.currency, locale)}
                </div>
                {p.taxes > 0 && (
                  <div className="text-[11px] text-fg-muted tabular-nums">
                    {t('dividends.taxes')}: {formatCurrency(p.taxes, p.currency, locale)}
                  </div>
                )}
              </>
            ),
          })}
        />
      )}
    </PageSection>
  );
}
