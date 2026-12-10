import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowDown,
  ArrowDownWideNarrow,
  ArrowUp,
  ArrowUpDown,
  ArrowUpNarrowWide,
  ChevronRight,
  Loader2,
  Search,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { EmptyState, ErrorBanner } from '@/components/domain/StateFeedback';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/Select';
import { Skeleton } from '@/components/ui/Skeleton';
import { TransactionBadge } from '@/components/ui/TransactionBadge';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useInfiniteTransactionsQuery } from '@/hooks/useQueries';
import { saveRouteScroll, useScrollRestoration } from '@/hooks/useScrollRestoration';
import { formatCurrency, formatDate, formatShares } from '@/lib/format';

const TX_TYPES = [
  'ALL',
  'BUY',
  'SELL',
  'DIVIDENDS',
  'DEPOSIT',
  'REMOVAL',
  'INTEREST',
  'TAXES',
  'FEES',
  'DELIVERY_INBOUND',
  'DELIVERY_OUTBOUND',
  'TRANSFER_IN',
  'TRANSFER_OUT',
];

type TxSortField = 'date' | 'type' | 'security' | 'account' | 'shares' | 'amount';
type SortDir = 'asc' | 'desc';

const VALID_SORT_FIELDS = new Set<string>(['date', 'type', 'security', 'account', 'shares', 'amount']);
const TX_STATE_KEY = 'folio.transactionsState.v2';

interface PersistedTxState {
  search: string;
  selectedType: string;
  sortBy: TxSortField;
  sortDir: SortDir;
}

function loadTxState(): PersistedTxState {
  try {
    const raw = sessionStorage.getItem(TX_STATE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PersistedTxState>;
      return {
        search: typeof parsed.search === 'string' ? parsed.search : '',
        selectedType: typeof parsed.selectedType === 'string' ? parsed.selectedType : 'ALL',
        sortBy:
          typeof parsed.sortBy === 'string' && VALID_SORT_FIELDS.has(parsed.sortBy)
            ? (parsed.sortBy as TxSortField)
            : 'date',
        sortDir: parsed.sortDir === 'asc' ? 'asc' : 'desc',
      };
    }
  } catch {
    // ignore
  }
  return { search: '', selectedType: 'ALL', sortBy: 'date', sortDir: 'desc' };
}

export function TransactionsPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { currency, locale } = usePortfolio();
  const initial = useMemo(() => loadTxState(), []);
  const [search, setSearch] = useState(initial.search);
  const [selectedType, setSelectedType] = useState(initial.selectedType);
  const [sortBy, setSortBy] = useState<TxSortField>(initial.sortBy);
  const [sortDir, setSortDir] = useState<SortDir>(initial.sortDir);
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    try {
      sessionStorage.setItem(
        TX_STATE_KEY,
        JSON.stringify({ search, selectedType, sortBy, sortDir }),
      );
    } catch {
      // ignore
    }
  }, [search, selectedType, sortBy, sortDir]);

  const txQuery = useInfiniteTransactionsQuery({
    type: selectedType === 'ALL' ? undefined : selectedType,
    search: search.trim() || undefined,
    sortBy,
    sortDir,
    pageSize: 50,
  });

  useScrollRestoration(Boolean(txQuery.data));

  const openSecurity = (uuid: string) => {
    saveRouteScroll('/transactions');
    navigate(`/securities/${uuid}`, { state: { fromTab: '/transactions' } });
  };

  const handleHeaderSort = (field: TxSortField) => {
    if (sortBy === field) {
      setSortDir((prev) => (prev === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortBy(field);
      setSortDir(field === 'security' || field === 'account' || field === 'type' ? 'asc' : 'desc');
    }
  };

  const transactions = useMemo(
    () => txQuery.data?.pages.flatMap((page) => page.transactions) ?? [],
    [txQuery.data],
  );

  const firstPage = txQuery.data?.pages[0];
  const totalCount = firstPage?.totalCount;
  const activeCurrency = firstPage?.currency ?? currency;
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = txQuery;

  // True infinite scroll with early 600px prefetch and zero scroll reset
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || !hasNextPage || isFetchingNextPage) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          void fetchNextPage();
        }
      },
      { rootMargin: '600px 0px' },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage]);

  if (txQuery.isError) {
    return (
      <div className="p-3.5 md:p-0">
        <ErrorBanner
          message={txQuery.error instanceof Error ? txQuery.error.message : undefined}
          onRetry={() => void txQuery.refetch()}
        />
      </div>
    );
  }

  const isInitialLoading = !txQuery.data && txQuery.isPending;

  const renderSortIcon = (field: TxSortField) => {
    if (sortBy !== field) return <ArrowUpDown className="h-3 w-3 opacity-50" />;
    return sortDir === 'asc' ? (
      <ArrowUp className="h-3.5 w-3.5 text-accent" />
    ) : (
      <ArrowDown className="h-3.5 w-3.5 text-accent" />
    );
  };

  return (
    <div className="space-y-0 md:space-y-5">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5 px-3.5 py-3 md:p-0 border-b border-border md:border-none bg-surface md:bg-transparent">
        <div>
          <h1 className="hidden md:block text-xl font-semibold tracking-tight text-fg">
            {t('transactions.title')}
          </h1>
          {totalCount !== undefined && (
            <p className="text-xs text-fg-muted md:mt-0.5 tabular-nums">
              {t('transactions.count', { count: totalCount })}
            </p>
          )}
        </div>

        <div className="flex flex-col gap-2 md:flex-row md:items-center">
          <div className="flex flex-row items-center gap-2">
            <div className="relative flex-1 sm:w-64">
              <Search className="h-4 w-4 text-fg-subtle absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <Input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t('transactions.searchPlaceholder')}
                aria-label={t('transactions.searchPlaceholder')}
                className="pl-9 h-10 md:h-9"
              />
            </div>

            <Select value={selectedType} onValueChange={setSelectedType}>
              <SelectTrigger
                aria-label={t('transactions.type')}
                className="w-32 sm:w-44 h-10 md:h-9 shrink-0"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {TX_TYPES.map((type) => (
                  <SelectItem key={type} value={type}>
                    {type === 'ALL'
                      ? t('transactions.allTypes')
                      : t(`transactions.types.${type}`, { defaultValue: type })}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Compact Mobile-Only Sort Controls */}
          <div className="flex md:hidden items-center gap-1.5">
            <Select
              value={sortBy}
              onValueChange={(val) => {
                const next = val as TxSortField;
                setSortBy(next);
                setSortDir(next === 'security' || next === 'account' || next === 'type' ? 'asc' : 'desc');
              }}
            >
              <SelectTrigger aria-label={t('holdings.sortBy')} className="flex-1 h-10">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="date">{t('transactions.date')}</SelectItem>
                <SelectItem value="amount">{t('transactions.amount')}</SelectItem>
                <SelectItem value="security">{t('transactions.security')}</SelectItem>
                <SelectItem value="type">{t('transactions.type')}</SelectItem>
                <SelectItem value="account">{t('transactions.account')}</SelectItem>
                <SelectItem value="shares">{t('transactions.shares')}</SelectItem>
              </SelectContent>
            </Select>

            <Button
              variant="secondary"
              size="icon"
              onClick={() => setSortDir((prev) => (prev === 'desc' ? 'asc' : 'desc'))}
              aria-label={t('holdings.sortDirection')}
              title={t('holdings.sortDirection')}
              className="h-10 w-10 shrink-0"
            >
              {sortDir === 'desc' ? (
                <ArrowDownWideNarrow className="h-4 w-4" />
              ) : (
                <ArrowUpNarrowWide className="h-4 w-4" />
              )}
            </Button>
          </div>
        </div>
      </div>

      {isInitialLoading ? (
        <div className="space-y-2 p-3.5 md:p-0">
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      ) : transactions.length === 0 ? (
        <Card bleed className="border-t-0 md:border-t">
          <EmptyState title={t('transactions.empty')} />
        </Card>
      ) : (
        <>
          {/* Desktop Sortable Table */}
          <Card className="hidden md:block overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm border-collapse">
                <thead>
                  <tr className="border-b border-border bg-surface-subtle text-xs">
                    {(
                      [
                        { field: 'date', label: t('transactions.date'), align: 'left' },
                        { field: 'type', label: t('transactions.type'), align: 'left' },
                        { field: 'security', label: t('transactions.security'), align: 'left' },
                        { field: 'account', label: t('transactions.account'), align: 'left' },
                        { field: 'shares', label: t('transactions.shares'), align: 'right' },
                        { field: 'amount', label: t('transactions.amount'), align: 'right' },
                      ] as const
                    ).map(({ field, label, align }) => {
                      const active = sortBy === field;
                      return (
                        <th
                          key={field}
                          scope="col"
                          className={`px-4 py-3 font-medium whitespace-nowrap ${
                            active ? 'text-fg' : 'text-fg-muted'
                          } ${align === 'right' ? 'text-right' : 'text-left'}`}
                        >
                          <button
                            type="button"
                            onClick={() => handleHeaderSort(field)}
                            className={`inline-flex items-center gap-1 hover:text-fg transition-colors cursor-pointer ${
                              align === 'right' ? 'flex-row-reverse' : ''
                            }`}
                          >
                            <span>{label}</span>
                            {renderSortIcon(field)}
                          </button>
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {transactions.map((tx) => (
                    <tr
                      key={tx.uuid}
                      onClick={tx.securityUuid ? () => openSecurity(tx.securityUuid!) : undefined}
                      className={`hover:bg-surface-hover transition-colors ${tx.securityUuid ? 'cursor-pointer' : ''}`}
                    >
                      <td className="px-4 py-3 tabular-nums text-fg-muted whitespace-nowrap">
                        {formatDate(tx.date, locale)}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <TransactionBadge type={tx.type} />
                      </td>
                      <td className="px-4 py-3 max-w-[260px]">
                        {tx.securityUuid && tx.securityName ? (
                          <Link
                            to={`/securities/${tx.securityUuid}`}
                            state={{ fromTab: '/transactions' }}
                            onClick={(e) => {
                              e.stopPropagation();
                              saveRouteScroll('/transactions');
                            }}
                            className="font-medium text-fg hover:text-accent transition-colors block truncate"
                          >
                            {tx.securityName}
                          </Link>
                        ) : (
                          <span className="text-fg-muted">—</span>
                        )}
                        {tx.note && (
                          <div className="text-xs text-fg-subtle truncate">{tx.note}</div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs text-fg-muted max-w-[180px] truncate">
                        {[tx.portfolioName, tx.accountName].filter(Boolean).join(' · ') || '—'}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-fg-muted whitespace-nowrap">
                        {tx.shares !== null && tx.shares !== 0
                          ? formatShares(tx.shares, locale)
                          : '—'}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="font-medium tabular-nums text-fg">
                          {formatCurrency(tx.amountInReportingCurrency, activeCurrency, locale)}
                        </div>
                        {(tx.fees > 0 || tx.taxes > 0) && (
                          <div className="text-[11px] text-fg-subtle tabular-nums">
                            {tx.fees > 0 &&
                              `${t('transactions.fees')}: ${formatCurrency(tx.fees, tx.currency, locale)}`}
                            {tx.fees > 0 && tx.taxes > 0 && ' · '}
                            {tx.taxes > 0 &&
                              `${t('transactions.taxes')}: ${formatCurrency(tx.taxes, tx.currency, locale)}`}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          {/* Mobile Dense Full-Width Feed (< 768px) — full-row clickable for security transactions */}
          <div className="md:hidden bg-surface divide-y divide-border border-b border-border">
            {transactions.map((tx) => {
              const clickable = Boolean(tx.securityUuid);
              return (
                <div
                  key={tx.uuid}
                  role={clickable ? 'link' : undefined}
                  tabIndex={clickable ? 0 : undefined}
                  aria-label={clickable ? tx.securityName ?? undefined : undefined}
                  onClick={clickable ? () => openSecurity(tx.securityUuid!) : undefined}
                  onKeyDown={
                    clickable
                      ? (e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            openSecurity(tx.securityUuid!);
                          }
                        }
                      : undefined
                  }
                  className={`px-3.5 py-2.5 min-h-[52px] flex items-center justify-between gap-2 ${
                    clickable ? 'active:bg-surface-hover cursor-pointer' : ''
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <TransactionBadge type={tx.type} compact />
                      <span className="text-[11px] text-fg-muted tabular-nums">
                        {formatDate(tx.date, locale)}
                      </span>
                    </div>
                    {tx.securityName && (
                      <div className="mt-1 text-sm font-medium text-fg truncate">
                        {tx.securityName}
                      </div>
                    )}
                    <div className="text-[11px] text-fg-muted truncate mt-0.5">
                      {[tx.portfolioName, tx.accountName].filter(Boolean).join(' · ')}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <div className="text-right">
                      <div className="text-sm font-semibold tabular-nums text-fg">
                        {formatCurrency(tx.amountInReportingCurrency, activeCurrency, locale)}
                      </div>
                      {tx.shares !== null && tx.shares !== 0 && (
                        <div className="text-[11px] text-fg-muted tabular-nums">
                          {formatShares(tx.shares, locale)} {t('instrument.shares')}
                        </div>
                      )}
                    </div>
                    {clickable && (
                      <ChevronRight className="h-4 w-4 text-fg-subtle shrink-0" aria-hidden="true" />
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Early-prefetch Infinite Scroll Sentinel (never unmounts existing rows) */}
          {hasNextPage && (
            <div
              ref={sentinelRef}
              aria-live="polite"
              className="py-4 flex items-center justify-center gap-2 text-xs text-fg-muted"
            >
              {isFetchingNextPage && (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  <span>{t('transactions.loadingMore')}</span>
                </>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
