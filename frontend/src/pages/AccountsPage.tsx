import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import type { LedgerResponse } from '@/api/types';
import { AccountsList } from '@/components/domain/AccountsList';
import { LedgerPanel } from '@/components/domain/LedgerPanel';
import { EmptyState, ErrorBanner } from '@/components/domain/StateFeedback';
import { Card } from '@/components/ui/Card';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { Skeleton } from '@/components/ui/Skeleton';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useAccountsQuery } from '@/hooks/useQueries';
import { cn } from '@/lib/cn';
import { formatCurrency } from '@/lib/format';

type StatusFilter = 'active' | 'all';
const STATUS_KEY = 'folio.accountsStatus.v1';
const SPLIT_QUERY = '(min-width: 1024px)';

function loadStatus(): StatusFilter {
  try {
    return localStorage.getItem(STATUS_KEY) === 'all' ? 'all' : 'active';
  } catch {
    return 'active';
  }
}

/**
 * "Accounts & Depots": read-only master/detail view of every cash account and depot.
 * Wide screens show list and statement side by side; narrower ones show the list at /accounts and
 * the statement at /accounts/:uuid (phones get the shell's back button).
 */
export function AccountsPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { uuid } = useParams<{ uuid: string }>();
  const { locale, setDetailTitle } = usePortfolio();
  const accountsQuery = useAccountsQuery();
  const [status, setStatus] = useState<StatusFilter>(loadStatus);
  const data = accountsQuery.data;

  useEffect(() => {
    try {
      localStorage.setItem(STATUS_KEY, status);
    } catch {
      // ignore
    }
  }, [status]);

  // Wide screens have room for the statement, so open the first active account instead of an empty pane.
  useEffect(() => {
    if (uuid || !data || !window.matchMedia(SPLIT_QUERY).matches) return;
    const first =
      data.accounts.find((a) => !a.retired) ??
      data.portfolios.find((p) => !p.retired) ??
      data.accounts[0] ??
      data.portfolios[0];
    if (first) navigate(`/accounts/${first.uuid}`, { replace: true });
  }, [uuid, data, navigate]);

  useEffect(() => () => setDetailTitle(null), [setDetailTitle]);
  const handleLoaded = useCallback(
    (ledger: LedgerResponse) => setDetailTitle(ledger.name),
    [setDetailTitle],
  );

  const selectItem = useCallback(
    (next: string) => {
      // In the split layout switching rows should not pile up history entries.
      navigate(`/accounts/${next}`, { replace: Boolean(uuid) && window.matchMedia(SPLIT_QUERY).matches });
    },
    [navigate, uuid],
  );

  if (accountsQuery.isError) {
    return (
      <div className="p-3.5 md:p-0">
        <ErrorBanner
          message={accountsQuery.error instanceof Error ? accountsQuery.error.message : undefined}
          onRetry={() => void accountsQuery.refetch()}
        />
      </div>
    );
  }

  const selectedIsRetired =
    data?.accounts.some((a) => a.uuid === uuid && a.retired) ||
    data?.portfolios.some((p) => p.uuid === uuid && p.retired);

  return (
    <div className="space-y-0 md:space-y-5">
      <div
        className={cn(
          'flex flex-row items-center justify-between gap-2.5 px-3.5 py-3 md:p-0 border-b border-border md:border-none bg-surface md:bg-transparent',
          uuid && 'hidden md:flex',
        )}
      >
        <div className="min-w-0">
          <h1 className="hidden md:block text-xl font-semibold tracking-tight text-fg">{t('accounts.title')}</h1>
          {data ? (
            <p className="text-xs text-fg-muted md:mt-0.5 tabular-nums truncate">
              {t('accounts.cashTotal')} {formatCurrency(data.cashTotal, data.currency, locale)} ·{' '}
              {t('accounts.securitiesTotal')} {formatCurrency(data.securitiesTotal, data.currency, locale)}
            </p>
          ) : (
            <p className="text-xs text-fg-muted md:mt-0.5">{t('accounts.subtitle')}</p>
          )}
        </div>
        <SegmentedControl
          value={status}
          onValueChange={setStatus}
          ariaLabel={t('accounts.statusFilter')}
          size="sm"
          options={[
            { value: 'active', label: t('accounts.active') },
            { value: 'all', label: t('accounts.all') },
          ]}
        />
      </div>

      <div className="lg:grid lg:grid-cols-[minmax(240px,320px)_minmax(0,1fr)] lg:gap-5 lg:items-start">
        <Card bleed className={cn('overflow-hidden border-t-0 md:border-t', uuid && 'hidden lg:block')}>
          {data ? (
            <AccountsList
              data={data}
              showRetired={status === 'all' || Boolean(selectedIsRetired)}
              selectedUuid={uuid}
              onSelect={selectItem}
            />
          ) : (
            <div className="space-y-2 p-3.5" aria-busy="true">
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
            </div>
          )}
        </Card>

        <div className={cn('min-w-0', !uuid && 'hidden lg:block')}>
          {uuid ? (
            <LedgerPanel key={uuid} uuid={uuid} fromTab="/accounts" onLoaded={handleLoaded} />
          ) : (
            <Card>
              <EmptyState title={t('accounts.selectHint')} />
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
