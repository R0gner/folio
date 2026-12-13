import { useCallback, useEffect, useMemo } from 'react';
import { Pencil } from 'lucide-react';
import { useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { AccountsList } from '@/components/domain/AccountsList';
import { LedgerPanel } from '@/components/domain/LedgerPanel';
import { Page, PageSection } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card } from '@/components/ui/Card';
import { EmptyState, ListSkeleton, QueryError, QueryState } from '@/components/ui/QueryState';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { isOneOf, usePersistentState } from '@/hooks/usePersistentState';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { usePageActions } from '@/hooks/usePageActions';
import { useAccountsQuery, useCanWrite } from '@/hooks/useQueries';
import { useScrollRestoration } from '@/hooks/useScrollRestoration';
import { cn } from '@/lib/cn';
import { formatCurrency } from '@/lib/format';
import { accountPath, dataAccountPath } from '@/lib/routes';

const STATUS_FILTERS = ['active', 'all'] as const;
type StatusFilter = (typeof STATUS_FILTERS)[number];
const SPLIT_QUERY = '(min-width: 1024px)';

/**
 * "Accounts & Depots": read-only master/detail view of every cash account and depot.
 * Wide screens show list and statement side by side; narrower ones show the list at /accounts and
 * the statement at /accounts/:uuid (phones get the shell's back button).
 */
export function AccountsPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { uuid } = useParams<{ uuid: string }>();
  const { locale } = usePortfolio();
  const accountsQuery = useAccountsQuery();
  const [status, setStatus] = usePersistentState<StatusFilter>('folio.accounts.status', 'active', {
    storage: 'local',
    isValid: isOneOf(STATUS_FILTERS),
  });
  const data = accountsQuery.data;
  useScrollRestoration(Boolean(data));
  const canWrite = useCanWrite();
  const actions = useMemo(
    () =>
      uuid && canWrite
        ? [{ id: 'edit', label: t('data.edit'), icon: Pencil, onSelect: () => navigate(dataAccountPath(uuid)) }]
        : [],
    [uuid, canWrite, t, navigate],
  );
  usePageActions(actions);

  // Wide screens have room for the statement, so open the first listed item instead of an empty pane
  // (under "Active" never a retired one: the list then shows its no-active hint).
  useEffect(() => {
    if (uuid || !data || !window.matchMedia(SPLIT_QUERY).matches) return;
    const first =
      data.accounts.find((a) => !a.retired) ??
      data.portfolios.find((p) => !p.retired) ??
      (status === 'all' ? (data.accounts[0] ?? data.portfolios[0]) : undefined);
    if (first) navigate(accountPath(first.uuid), { replace: true });
  }, [uuid, data, navigate, status]);

  const selectItem = useCallback(
    (next: string) => {
      // In the split layout switching rows should not pile up history entries.
      navigate(accountPath(next), { replace: Boolean(uuid) && window.matchMedia(SPLIT_QUERY).matches });
    },
    [navigate, uuid],
  );

  return (
    <Page>
      <PageHeader
        title={t('accounts.title')}
        subtitle={
          data
            ? `${t('accounts.cashTotal')} ${formatCurrency(status === 'all' ? data.cashTotal : data.activeCashTotal, data.currency, locale)} · ${t('accounts.securitiesTotal')} ${formatCurrency(status === 'all' ? data.securitiesTotal : data.activeSecuritiesTotal, data.currency, locale)}`
            : t('accounts.subtitle')
        }
        actionsLayout="inline"
        actions={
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
        }
        className={cn(uuid && 'hidden md:flex')}
      />

      {accountsQuery.isError ? (
        <QueryError query={accountsQuery} />
      ) : (
        <div className="lg:grid lg:grid-cols-[minmax(240px,320px)_minmax(0,1fr)] lg:gap-5 lg:items-start">
          <PageSection className={cn(uuid && 'hidden lg:block')}>
            <QueryState query={accountsQuery} loading={<ListSkeleton className="p-3.5" />}>
              {(accounts) => (
                <AccountsList
                  data={accounts}
                  showRetired={status === 'all'}
                  selectedUuid={uuid}
                  onSelect={selectItem}
                />
              )}
            </QueryState>
          </PageSection>

          <div className={cn('min-w-0', !uuid && 'hidden lg:block')}>
            {uuid ? (
              <LedgerPanel key={uuid} uuid={uuid} />
            ) : (
              <Card>
                <EmptyState title={t('accounts.selectHint')} />
              </Card>
            )}
          </div>
        </div>
      )}
    </Page>
  );
}
