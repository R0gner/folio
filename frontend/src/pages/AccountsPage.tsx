import { useCallback, useEffect, useMemo } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { AccountsList } from '@/components/domain/AccountsList';
import { LedgerPanel } from '@/components/domain/LedgerPanel';
import { Page, PageSection } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState, ListSkeleton, QueryError, QueryState } from '@/components/ui/QueryState';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { SplitView, TabletBack } from '@/components/ui/SplitView';
import { isOneOf, usePersistentState } from '@/hooks/usePersistentState';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { usePageActions } from '@/hooks/usePageActions';
import { useAccountsQuery } from '@/hooks/useQueries';
import { useCsvExportAction } from '@/hooks/useCsvExportAction';
import { useEditActions } from '@/hooks/useEditActions';
import { sortAccounts } from '@/lib/accounts';
import { FROM_DESKTOP, matchesMedia } from '@/lib/breakpoints';
import { cn } from '@/lib/cn';
import { formatCurrency } from '@/lib/format';
import { accountPath } from '@/lib/routes';

const STATUS_FILTERS = ['active', 'all'] as const;
type StatusFilter = (typeof STATUS_FILTERS)[number];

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
  const selectedExists = Boolean(
    uuid && (data?.accounts.some((a) => a.uuid === uuid) || data?.portfolios.some((p) => p.uuid === uuid)),
  );
  const notFound = Boolean(uuid && data && !selectedExists);
  const editActions = useEditActions({ kind: 'accounts', selected: notFound ? undefined : uuid });
  const exportAction = useCsvExportAction(selectedExists && uuid ? { kind: 'account', uuid } : null, {
    labelKey: 'export.csvStatement',
  });
  const actions = useMemo(
    () => (exportAction ? [...editActions, exportAction] : editActions),
    [editActions, exportAction],
  );
  usePageActions(actions);

  // Wide screens have room for the statement, so open the first listed item instead of an empty pane
  // (under "Active" never a retired one: the list then shows its no-active hint).
  useEffect(() => {
    if (uuid || !data || !matchesMedia(FROM_DESKTOP)) return;
    const sortedAccounts = sortAccounts(data.accounts, locale);
    const sortedPortfolios = sortAccounts(data.portfolios, locale);
    const first =
      sortedAccounts.find((a) => !a.retired) ??
      sortedPortfolios.find((p) => !p.retired) ??
      (status === 'all' ? (sortedAccounts[0] ?? sortedPortfolios[0]) : undefined);
    if (first) navigate(accountPath(first.uuid), { replace: true });
  }, [uuid, data, locale, navigate, status]);

  const selectItem = useCallback(
    (next: string) => {
      // In the split layout switching rows should not pile up history entries.
      navigate(accountPath(next), { replace: Boolean(uuid) && matchesMedia(FROM_DESKTOP) });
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
        className={cn(uuid && 'hidden lg:flex')}
      />

      {accountsQuery.isError ? (
        <QueryError query={accountsQuery} />
      ) : (
        <SplitView
          storageKey="folio.split.accounts"
          width={{ initial: 300, min: 220, max: 640 }}
          className="lg:items-start"
          asideClassName={cn(uuid && 'hidden lg:block')}
          aside={
            <PageSection>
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
          }
        >
          <div className={cn('min-w-0', !uuid && 'hidden lg:block')}>
            {uuid ? (
              <>
                <TabletBack />
                {notFound ? (
                  <PageSection>
                    <EmptyState
                      title={t('accounts.notFound')}
                      action={
                        <Button variant="secondary" size="sm" onClick={() => navigate('/accounts', { replace: true })}>
                          {t('accounts.toList')}
                        </Button>
                      }
                    />
                  </PageSection>
                ) : (
                  <LedgerPanel key={uuid} uuid={uuid} />
                )}
              </>
            ) : (
              // Nothing to choose from an empty file: the list says so.
              data &&
              data.accounts.length + data.portfolios.length > 0 && (
                <Card>
                  <EmptyState title={t('accounts.selectHint')} />
                </Card>
              )
            )}
          </div>
        </SplitView>
      )}
    </Page>
  );
}
