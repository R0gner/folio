import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowUpRight,
  ChevronRight,
  Coins,
  ExternalLink,
  Receipt,
  Wallet,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { DividendBySecurity, DividendPayment } from '@/api/types';
import { DividendBarChart } from '@/components/charts/DividendBarChart';
import { KpiCard } from '@/components/domain/KpiCard';
import { EmptyState, ErrorBanner } from '@/components/domain/StateFeedback';
import { TimeframeBar } from '@/components/domain/TimeframeBar';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { DataTable, type DataTableColumn } from '@/components/ui/DataTable';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { Skeleton } from '@/components/ui/Skeleton';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useDividendsQuery } from '@/hooks/useQueries';
import { saveRouteScroll, useScrollRestoration } from '@/hooks/useScrollRestoration';
import { formatCurrency, formatDate, formatShares } from '@/lib/format';

type BreakdownSortField = 'name' | 'paymentsCount' | 'lastPaymentDate' | 'totalAmount';
type PayoutSortField = 'date' | 'accountName' | 'shares' | 'grossAmount' | 'taxes' | 'netAmount';

export function DividendsPage() {
  const { uuid: selectedSecurityUuid } = useParams<{ uuid?: string }>();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { currency, locale, dateRange, setDetailTitle } = usePortfolio();
  const [groupMode, setGroupMode] = useState<'monthly' | 'annual'>('monthly');

  // Summary table sorting
  const [sortBy, setSortBy] = useState<BreakdownSortField>('totalAmount');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  // Per-security payout table sorting
  const [payoutSortBy, setPayoutSortBy] = useState<PayoutSortField>('date');
  const [payoutSortDir, setPayoutSortDir] = useState<'asc' | 'desc'>('desc');

  const dividendsQuery = useDividendsQuery(dateRange);
  const data = dividendsQuery.data;
  const activeCurrency = data?.currency ?? currency;

  useScrollRestoration(Boolean(dividendsQuery.data) && !selectedSecurityUuid);

  const selectedSecurity = useMemo(
    () =>
      selectedSecurityUuid
        ? (data?.bySecurity ?? []).find((s) => s.securityUuid === selectedSecurityUuid) ?? null
        : null,
    [data?.bySecurity, selectedSecurityUuid],
  );

  // Sync mobile sticky top bar title when viewing a security's dividend payouts
  useEffect(() => {
    if (selectedSecurityUuid && selectedSecurity?.name) {
      setDetailTitle(selectedSecurity.name);
      if (window.innerWidth < 768) {
        window.scrollTo({ top: 0, behavior: 'instant' });
      }
    } else if (!selectedSecurityUuid) {
      setDetailTitle(null);
    }
    return () => setDetailTitle(null);
  }, [selectedSecurityUuid, selectedSecurity?.name, setDetailTitle]);

  const sortedBySecurity = useMemo(() => {
    const list = (data?.bySecurity ?? []).slice();
    const dir = sortDir === 'asc' ? 1 : -1;
    list.sort((a, b) => {
      let cmp = 0;
      switch (sortBy) {
        case 'name':
          cmp = a.name.localeCompare(b.name);
          break;
        case 'paymentsCount':
          cmp = a.paymentsCount - b.paymentsCount;
          break;
        case 'lastPaymentDate':
          cmp = (a.lastPaymentDate ?? '').localeCompare(b.lastPaymentDate ?? '');
          break;
        case 'totalAmount':
        default:
          cmp = a.totalAmount - b.totalAmount;
          break;
      }
      if (cmp !== 0) return cmp * dir;
      return b.totalAmount - a.totalAmount;
    });
    return list;
  }, [data?.bySecurity, sortBy, sortDir]);

  const securityPayouts = useMemo(() => {
    if (!selectedSecurityUuid) return [];
    const list = (data?.payments ?? []).filter((p) => p.securityUuid === selectedSecurityUuid);
    const dir = payoutSortDir === 'asc' ? 1 : -1;
    return list.slice().sort((a, b) => {
      let cmp = 0;
      switch (payoutSortBy) {
        case 'accountName':
          cmp = (a.accountName ?? '').localeCompare(b.accountName ?? '');
          break;
        case 'shares':
          cmp = (a.shares ?? 0) - (b.shares ?? 0);
          break;
        case 'grossAmount':
          cmp = a.grossAmount - b.grossAmount;
          break;
        case 'taxes':
          cmp = a.taxes - b.taxes;
          break;
        case 'netAmount':
          cmp = a.netAmount - b.netAmount;
          break;
        case 'date':
        default:
          cmp = a.date.localeCompare(b.date);
          break;
      }
      if (cmp !== 0) return cmp * dir;
      return b.date.localeCompare(a.date);
    });
  }, [data?.payments, selectedSecurityUuid, payoutSortBy, payoutSortDir]);

  const isInitialLoading = !dividendsQuery.data && dividendsQuery.isPending;
  const hasInterest = (data?.totalInterest ?? 0) > 0;

  const handleSummarySort = (key: string) => {
    const field = key as BreakdownSortField;
    if (sortBy === field) {
      setSortDir((prev) => (prev === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortBy(field);
      setSortDir(field === 'name' ? 'asc' : 'desc');
    }
  };

  const handlePayoutSort = (key: string) => {
    const field = key as PayoutSortField;
    if (payoutSortBy === field) {
      setPayoutSortDir((prev) => (prev === 'desc' ? 'asc' : 'desc'));
    } else {
      setPayoutSortBy(field);
      setPayoutSortDir(field === 'accountName' ? 'asc' : 'desc');
    }
  };

  const summaryColumns = useMemo<DataTableColumn<DividendBySecurity>[]>(
    () => [
      {
        id: 'name',
        header: t('dividends.security'),
        sortKey: 'name',
        cellClassName: 'max-w-[320px]',
        cell: (sec) => (
          <Link
            to={`/securities/${sec.securityUuid}`}
            state={{ fromTab: '/dividends' }}
            onClick={(e) => {
              e.stopPropagation();
              saveRouteScroll('/dividends');
            }}
            className="folio-link-hover font-medium text-fg hover:text-accent hover:underline underline-offset-4 inline-flex items-center gap-1 max-w-full group/link cursor-pointer"
          >
            <span className="truncate">{sec.name}</span>
            <ArrowUpRight
              className="folio-link-icon w-3.5 h-3.5 shrink-0 text-fg-muted group-hover/link:text-accent transition-colors"
              aria-hidden="true"
            />
          </Link>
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
              {formatCurrency(sec.totalAmount, activeCurrency, locale)}
            </span>
            <ChevronRight className="h-4 w-4 text-fg-subtle shrink-0" aria-hidden="true" />
          </div>
        ),
      },
    ],
    [t, locale, activeCurrency],
  );

  const payoutColumns = useMemo<DataTableColumn<DividendPayment>[]>(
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

  const openSecurityDividends = (secUuid: string) => {
    saveRouteScroll('/dividends');
    navigate(`/dividends/${secUuid}`);
  };

  const backToSummary = () => {
    const historyState = window.history.state as { idx?: number } | null;
    if (historyState && typeof historyState.idx === 'number' && historyState.idx > 0) {
      navigate(-1);
    } else {
      navigate('/dividends');
    }
  };

  if (dividendsQuery.isError) {
    return (
      <div className="p-3.5 md:p-0">
        <ErrorBanner
          message={dividendsQuery.error instanceof Error ? dividendsQuery.error.message : undefined}
          onRetry={() => void dividendsQuery.refetch()}
        />
      </div>
    );
  }

  return (
    <div className="space-y-0 md:space-y-5">
      {/* Top Timeframe Bar + KPIs + Stacked Bar Chart (hidden on mobile when viewing per-security sub-view) */}
      <div className={selectedSecurityUuid ? 'hidden md:block space-y-5' : 'space-y-0 md:space-y-5'}>
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-2 px-2.5 py-2 md:p-0 border-b border-border md:border-none bg-surface md:bg-transparent">
          <h1 className="hidden md:block text-xl font-semibold tracking-tight text-fg">
            {t('dividends.title')}
          </h1>
          <TimeframeBar className="w-full md:w-auto" />
        </div>

        {/* Dividend KPIs */}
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

        {/* Stacked Bar Chart with Crisp Inline Legend */}
        <Card bleed className="border-t-0 md:border-t">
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
            {isInitialLoading ? (
              <div className="px-2 md:px-0">
                <Skeleton className="h-[260px] w-full" />
              </div>
            ) : data && (data.byMonth.length > 0 || data.byYear.length > 0) ? (
              <DividendBarChart
                mode={groupMode}
                byMonth={data.byMonth}
                byYear={data.byYear}
                currency={activeCurrency}
                className="h-[250px] sm:h-[300px]"
              />
            ) : (
              <EmptyState title={t('dividends.empty')} />
            )}
          </CardContent>
        </Card>
      </div>

      {/* Breakdown Card: Summary Table OR In-Place Per-Security Payouts Sub-View */}
      <Card bleed className="border-t-0 md:border-t overflow-hidden">
        {selectedSecurityUuid ? (
          <>
            {/* Per-Security Payouts Header */}
            <CardHeader className="border-b border-border pb-3">
              <div className="flex items-center gap-2 min-w-0">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={backToSummary}
                  className="hidden md:inline-flex -ml-2 h-8 shrink-0"
                >
                  <ArrowLeft className="h-4 w-4" />
                  {t('controls.back')}
                </Button>
                <div className="min-w-0">
                  {selectedSecurity ? (
                    <Link
                      to={`/securities/${selectedSecurity.securityUuid}`}
                      state={{ fromTab: '/dividends' }}
                      className="hidden md:inline-flex items-center gap-1.5 text-sm font-semibold text-fg hover:text-accent hover:underline truncate"
                    >
                      <span className="truncate">{selectedSecurity.name}</span>
                      <ExternalLink className="h-3.5 w-3.5 shrink-0 opacity-70" aria-hidden="true" />
                    </Link>
                  ) : (
                    <CardTitle>{t('dividends.payments')}</CardTitle>
                  )}
                  <div className="text-xs text-fg-muted tabular-nums">
                    {securityPayouts.length} {t('dividends.payments')}
                    {selectedSecurity
                      ? ` · ${formatCurrency(selectedSecurity.totalAmount, activeCurrency, locale)}`
                      : ''}
                  </div>
                </div>
              </div>

              {selectedSecurity && (
                <Button variant="secondary" size="sm" asChild className="md:hidden shrink-0">
                  <Link
                    to={`/securities/${selectedSecurity.securityUuid}`}
                    state={{ fromTab: '/dividends' }}
                  >
                    {t('dividends.viewSecurity')}
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                </Button>
              )}
            </CardHeader>

            <CardContent className="px-0 pb-1 md:px-0 md:pb-0">
              {isInitialLoading ? (
                <div className="space-y-2 p-3.5 md:p-5">
                  <Skeleton className="h-10 w-full" />
                  <Skeleton className="h-10 w-full" />
                </div>
              ) : securityPayouts.length === 0 ? (
                <EmptyState title={t('dividends.empty')} />
              ) : (
                <>
                  {/* Canonical Desktop Sortable Per-Security Payouts DataTable */}
                  <div className="hidden md:block">
                    <DataTable
                      data={securityPayouts}
                      columns={payoutColumns}
                      getRowKey={(p) => p.uuid}
                      sortBy={payoutSortBy}
                      sortDir={payoutSortDir}
                      onSort={handlePayoutSort}
                      compact
                    />
                  </div>

                  {/* Mobile Compact Payouts List */}
                  <div className="md:hidden divide-y divide-border">
                    {securityPayouts.map((p) => (
                      <div
                        key={p.uuid}
                        className="flex items-center justify-between gap-3 py-2.5 px-3.5 text-sm"
                      >
                        <div className="min-w-0">
                          <div className="text-sm font-medium text-fg tabular-nums">
                            {formatDate(p.date, locale)}
                          </div>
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
                        </div>
                        <div className="text-right shrink-0">
                          <div className="font-semibold tabular-nums text-positive">
                            {formatCurrency(p.netAmount, p.currency, locale)}
                          </div>
                          {p.taxes > 0 && (
                            <div className="text-[11px] text-fg-muted tabular-nums">
                              {t('dividends.taxes')}: {formatCurrency(p.taxes, p.currency, locale)}
                            </div>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </CardContent>
          </>
        ) : (
          <>
            {/* Summary Breakdown Header */}
            <CardHeader>
              <CardTitle>{t('dividends.breakdownTitle')}</CardTitle>
            </CardHeader>
            <CardContent className="px-0 pb-1 md:px-0 md:pb-0">
              {isInitialLoading ? (
                <div className="space-y-2 px-3.5 md:px-5 md:pb-5">
                  <Skeleton className="h-12 w-full" />
                  <Skeleton className="h-12 w-full" />
                  <Skeleton className="h-12 w-full" />
                </div>
              ) : sortedBySecurity.length === 0 ? (
                <EmptyState title={t('dividends.empty')} />
              ) : (
                <>
                  {/* Canonical Desktop Sortable Breakdown DataTable */}
                  <div className="hidden md:block">
                    <DataTable
                      data={sortedBySecurity}
                      columns={summaryColumns}
                      getRowKey={(sec) => sec.securityUuid}
                      sortBy={sortBy}
                      sortDir={sortDir}
                      onSort={handleSummarySort}
                      onRowClick={(sec) => openSecurityDividends(sec.securityUuid)}
                      getRowAriaLabel={(sec) => sec.name}
                      rowRole="button"
                      compact
                      borderedTop
                    />
                  </div>

                  {/* Mobile Compact Breakdown List */}
                  <div className="md:hidden divide-y divide-border">
                    {sortedBySecurity.map((sec) => (
                      <div
                        key={sec.securityUuid}
                        role="button"
                        tabIndex={0}
                        aria-label={sec.name}
                        onClick={() => openSecurityDividends(sec.securityUuid)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            openSecurityDividends(sec.securityUuid);
                          }
                        }}
                        className="flex items-center justify-between gap-2.5 min-h-[52px] py-2.5 px-3.5 active:bg-surface-hover transition-colors cursor-pointer"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-medium text-fg truncate">{sec.name}</div>
                          <div className="text-xs text-fg-muted truncate tabular-nums">
                            {sec.paymentsCount} {t('dividends.payments')}
                            {sec.lastPaymentDate
                              ? ` · ${formatDate(sec.lastPaymentDate, locale)}`
                              : ''}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="text-sm font-semibold tabular-nums text-positive whitespace-nowrap">
                            {formatCurrency(sec.totalAmount, activeCurrency, locale)}
                          </span>
                          <Link
                            to={`/securities/${sec.securityUuid}`}
                            state={{ fromTab: '/dividends' }}
                            onClick={(e) => {
                              e.stopPropagation();
                              saveRouteScroll('/dividends');
                            }}
                            aria-label={`${t('dividends.viewSecurity')}: ${sec.name}`}
                            title={t('dividends.viewSecurity')}
                            className="folio-link-hover inline-flex items-center justify-center min-w-[36px] min-h-[36px] rounded-lg text-fg-muted hover:text-accent hover:bg-surface-hover active:bg-surface-hover transition-colors"
                          >
                            <ArrowUpRight className="folio-link-icon h-4 w-4" aria-hidden="true" />
                          </Link>
                          <ChevronRight className="h-4 w-4 text-fg-subtle shrink-0" aria-hidden="true" />
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </CardContent>
          </>
        )}
      </Card>
    </div>
  );
}
