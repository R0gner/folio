import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Briefcase, ChevronDown, Lock, Plus, Trash2, Wallet } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type {
  AccountsResponse,
  CashAccountSummary,
  Change,
  PortfolioAccountSummary,
} from '@/api/types';
import { Page, PageSection } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { DraftConflict } from '@/components/maintenance/DraftConflict';
import { NoteField } from '@/components/maintenance/MaskLayout';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { CardTitle } from '@/components/ui/Card';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Notice } from '@/components/ui/Notice';
import { PageTabs, TabPanel } from '@/components/ui/PageTabs';
import { ListSkeleton, MutationError, QueryState } from '@/components/ui/QueryState';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/Select';
import { Switch } from '@/components/ui/Switch';
import { useDraft } from '@/hooks/useDraft';
import { useGuardedSave } from '@/hooks/useGuardedSave';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useAccountsQuery, useDataChangesMutation, useWriteLockReason } from '@/hooks/useQueries';
import { useReportUnsavedEdits } from '@/hooks/useUnsavedEdits';
import { partitionAccounts } from '@/lib/accounts';
import { FROM_TABLET } from '@/lib/breakpoints';
import { cn } from '@/lib/cn';
import { currencyOptions } from '@/lib/currencies';
import { formatCurrency } from '@/lib/format';
import { dataAccountPath } from '@/lib/routes';

const NEW_ACCOUNT = 'new-account';
const NEW_DEPOT = 'new-depot';
const NO_REFERENCE = '__none';

type MobileTab = 'accounts' | 'depots';

/**
 * Accounts & depots maintenance (Concept A — Two-Column Accordion):
 * - Desktop (`>= lg`): Accounts card left, Depots card right; Tablet (`md..lg`): stacked cleanly;
 *   Mobile (`< md`): two `PageTabs` (`Accounts | Depots`) with inline accordions.
 * - Active items always appear first (sorted alphabetically); inactive items rest in a collapsible
 *   disclosure section underneath.
 * - Inline `+ New account` / `+ New depot` triggers sit at the top of each list.
 * - Deep links `/data/accounts/new-account`, `/data/accounts/new-depot`, `/data/accounts/:uuid`,
 *   `/data/accounts/account/:uuid`, and `/data/accounts/depot/:uuid` auto-open the matching card/row.
 */
export function DataAccountsPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { kind: routeKind, target } = useParams<{ kind?: string; target?: string }>();
  const { locale, selectedFile } = usePortfolio();
  const accountsQuery = useAccountsQuery();
  const writeLock = useWriteLockReason();
  const fromTablet = useMediaQuery(FROM_TABLET);

  const [mobileTab, setMobileTab] = useState<MobileTab>(() =>
    target === NEW_DEPOT || routeKind === 'depot' ? 'depots' : 'accounts',
  );
  const [inactiveAccountsOpen, setInactiveAccountsOpen] = useState(false);
  const [inactiveDepotsOpen, setInactiveDepotsOpen] = useState(false);

  const data = accountsQuery.data;

  const { active: activeAccounts, inactive: inactiveAccounts } = useMemo(
    () => partitionAccounts(data?.accounts ?? [], locale),
    [data?.accounts, locale],
  );
  const { active: activeDepots, inactive: inactiveDepots } = useMemo(
    () => partitionAccounts(data?.portfolios ?? [], locale),
    [data?.portfolios, locale],
  );

  const isCreatingAccount = !writeLock && !routeKind && target === NEW_ACCOUNT;
  const isCreatingDepot = !writeLock && !routeKind && target === NEW_DEPOT;

  const matchedAccount = useMemo(
    () =>
      data && target && target !== NEW_ACCOUNT && target !== NEW_DEPOT && (!routeKind || routeKind === 'account')
        ? data.accounts.find((a) => a.uuid === target)
        : undefined,
    [data, routeKind, target],
  );
  const matchedDepot = useMemo(
    () =>
      data && target && target !== NEW_ACCOUNT && target !== NEW_DEPOT && (!routeKind || routeKind === 'depot')
        ? data.portfolios.find((p) => p.uuid === target)
        : undefined,
    [data, routeKind, target],
  );

  const isNotFound = Boolean(
    data && target && target !== NEW_ACCOUNT && target !== NEW_DEPOT && !matchedAccount && !matchedDepot,
  );

  // Sync mobile tab and inactive disclosure only when navigating to a new target (never on refetch after save).
  const syncedTargetRef = useRef<string | undefined>(undefined);
  useEffect(() => {
    const key = target ? `${routeKind ?? ''}:${target}:${Boolean(matchedAccount)}:${Boolean(matchedDepot)}` : undefined;
    if (!target) {
      syncedTargetRef.current = undefined;
      return;
    }
    if (!isCreatingDepot && !isCreatingAccount && !matchedAccount && !matchedDepot) return;
    if (syncedTargetRef.current === `${routeKind ?? ''}:${target}`) return;
    syncedTargetRef.current = `${routeKind ?? ''}:${target}`;
    void key;
    if (isCreatingDepot || matchedDepot) {
      setMobileTab('depots');
      if (matchedDepot?.retired) setInactiveDepotsOpen(true);
    } else if (isCreatingAccount || matchedAccount) {
      setMobileTab('accounts');
      if (matchedAccount?.retired) setInactiveAccountsOpen(true);
    }
  }, [routeKind, target, isCreatingAccount, isCreatingDepot, matchedAccount, matchedDepot]);

  const openTarget = (next?: string) => navigate(dataAccountPath(next), { replace: true });
  const toggleUuid = (uuid: string) => {
    const isCurrentlyOpen = matchedAccount?.uuid === uuid || matchedDepot?.uuid === uuid;
    openTarget(isCurrentlyOpen ? undefined : uuid);
  };

  const baseCurrency = selectedFile?.baseCurrency ?? data?.currency ?? 'EUR';
  const currencies = useMemo(
    () => currencyOptions([baseCurrency, ...(data?.accounts.map((a) => a.currency) ?? [])]),
    [baseCurrency, data?.accounts],
  );
  const accountNames = useMemo(
    () => new Map((data?.accounts ?? []).map((a) => [a.uuid, a.name])),
    [data?.accounts],
  );
  const depotsByReference = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const depot of data?.portfolios ?? []) {
      if (!depot.referenceAccountUuid) continue;
      const list = map.get(depot.referenceAccountUuid) ?? [];
      list.push(depot.name);
      map.set(depot.referenceAccountUuid, list);
    }
    return map;
  }, [data?.portfolios]);

  const inactiveCount = inactiveAccounts.length + inactiveDepots.length;
  const summarySubtitle = data ? (
    <p className="text-xs text-fg-muted mt-0.5 tabular-nums">
      {[
        t('data.accounts.summaryActiveAccounts', { count: activeAccounts.length }),
        t('data.accounts.summaryActiveDepots', { count: activeDepots.length }),
        ...(inactiveCount > 0 ? [t('data.accounts.summaryInactive', { count: inactiveCount })] : []),
      ].join(' · ')}
    </p>
  ) : undefined;

  const renderAccountsColumn = (showHeader: boolean, current: AccountsResponse) => (
    <EntityColumn
      showHeader={showHeader}
      title={t('accounts.cashAccounts')}
      icon={<Wallet className="h-4 w-4 text-fg-muted shrink-0" aria-hidden="true" />}
      activeCount={activeAccounts.length}
      total={formatCurrency(current.activeCashTotal, current.currency, locale)}
      canWrite={!writeLock}
      createLabel={t('data.accounts.newAccount')}
      creating={isCreatingAccount}
      onStartCreate={() => openTarget(NEW_ACCOUNT)}
      createForm={
        isCreatingAccount ? (
          <AccountCreateCard
            baseCurrency={baseCurrency}
            currencies={currencies}
            onClose={() => openTarget()}
          />
        ) : null
      }
      emptyMessage={
        current.accounts.length === 0 ? t('data.accounts.emptyAccounts') : t('data.accounts.noActiveAccounts')
      }
      hasActiveItems={activeAccounts.length > 0}
      activeRows={activeAccounts.map((account) => (
        <AccountAccordionRow
          key={account.uuid}
          account={account}
          reportingCurrency={current.currency}
          currencies={currencies}
          referencedByDepots={depotsByReference.get(account.uuid) ?? []}
          expanded={matchedAccount?.uuid === account.uuid}
          writeLock={writeLock}
          onToggle={() => toggleUuid(account.uuid)}
          onClose={() => openTarget()}
        />
      ))}
      inactiveLabel={t('data.accounts.inactiveAccounts')}
      inactiveCount={inactiveAccounts.length}
      inactiveOpen={inactiveAccountsOpen}
      onToggleInactive={() => setInactiveAccountsOpen((prev) => !prev)}
      inactiveRows={inactiveAccounts.map((account) => (
        <AccountAccordionRow
          key={account.uuid}
          account={account}
          reportingCurrency={current.currency}
          currencies={currencies}
          referencedByDepots={depotsByReference.get(account.uuid) ?? []}
          expanded={matchedAccount?.uuid === account.uuid}
          writeLock={writeLock}
          onToggle={() => toggleUuid(account.uuid)}
          onClose={() => openTarget()}
        />
      ))}
    />
  );

  const renderDepotsColumn = (showHeader: boolean, current: AccountsResponse) => (
    <EntityColumn
      showHeader={showHeader}
      title={t('accounts.depots')}
      icon={<Briefcase className="h-4 w-4 text-fg-muted shrink-0" aria-hidden="true" />}
      activeCount={activeDepots.length}
      total={formatCurrency(current.activeSecuritiesTotal, current.currency, locale)}
      canWrite={!writeLock}
      createLabel={t('data.accounts.newDepot')}
      creating={isCreatingDepot}
      onStartCreate={() => openTarget(NEW_DEPOT)}
      createForm={
        isCreatingDepot ? (
          <DepotCreateCard
            accounts={current.accounts}
            onClose={() => openTarget()}
          />
        ) : null
      }
      emptyMessage={
        current.portfolios.length === 0 ? t('data.accounts.emptyDepots') : t('data.accounts.noActiveDepots')
      }
      hasActiveItems={activeDepots.length > 0}
      activeRows={activeDepots.map((depot) => (
        <DepotAccordionRow
          key={depot.uuid}
          depot={depot}
          reportingCurrency={current.currency}
          accounts={current.accounts}
          referenceAccountName={depot.referenceAccountUuid ? accountNames.get(depot.referenceAccountUuid) : undefined}
          expanded={matchedDepot?.uuid === depot.uuid}
          writeLock={writeLock}
          onToggle={() => toggleUuid(depot.uuid)}
          onClose={() => openTarget()}
        />
      ))}
      inactiveLabel={t('data.accounts.inactiveDepots')}
      inactiveCount={inactiveDepots.length}
      inactiveOpen={inactiveDepotsOpen}
      onToggleInactive={() => setInactiveDepotsOpen((prev) => !prev)}
      inactiveRows={inactiveDepots.map((depot) => (
        <DepotAccordionRow
          key={depot.uuid}
          depot={depot}
          reportingCurrency={current.currency}
          accounts={current.accounts}
          referenceAccountName={depot.referenceAccountUuid ? accountNames.get(depot.referenceAccountUuid) : undefined}
          expanded={matchedDepot?.uuid === depot.uuid}
          writeLock={writeLock}
          onToggle={() => toggleUuid(depot.uuid)}
          onClose={() => openTarget()}
        />
      ))}
    />
  );

  return (
    <Page>
      <PageHeader
        variant="detail"
        backLabel={t('data.accounts.backToAccounts')}
        title={t('data.accounts.manage')}
        adornment={<Badge variant="accent">{t('nav.sections.data')}</Badge>}
        subtitle={summarySubtitle}
      />

      {writeLock && (
        <div className="px-3.5 pt-3 md:p-0">
          <Notice tone="warning">{writeLock}</Notice>
        </div>
      )}

      {isNotFound && (
        <div className="px-3.5 pt-3 md:p-0">
          <Notice tone="warning">{t('data.accounts.notFound')}</Notice>
        </div>
      )}

      <QueryState
        query={accountsQuery}
        loading={
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 md:gap-5">
            <PageSection>
              <ListSkeleton className="p-3.5" />
            </PageSection>
            <PageSection className="hidden lg:block">
              <ListSkeleton className="p-3.5" />
            </PageSection>
          </div>
        }
      >
        {(current) =>
          fromTablet ? (
            <div className="grid grid-cols-1 lg:grid-cols-2 lg:items-start gap-5">
              {renderAccountsColumn(true, current)}
              {renderDepotsColumn(true, current)}
            </div>
          ) : (
            <>
              <div className="folio-sticky-tabs sticky top-12 z-20 bg-surface">
                <PageTabs
                  value={mobileTab}
                  onValueChange={setMobileTab}
                  ariaLabel={t('data.accounts.tabsLabel')}
                  tabs={[
                    { value: 'accounts', label: t('accounts.cashAccounts'), icon: Wallet, count: activeAccounts.length },
                    { value: 'depots', label: t('accounts.depots'), icon: Briefcase, count: activeDepots.length },
                  ]}
                />
              </div>
              <TabPanel index={mobileTab === 'accounts' ? 0 : 1}>
                {mobileTab === 'accounts'
                  ? renderAccountsColumn(false, current)
                  : renderDepotsColumn(false, current)}
              </TabPanel>
            </>
          )
        }
      </QueryState>
    </Page>
  );
}

interface EntityColumnProps {
  showHeader: boolean;
  title: string;
  icon: ReactNode;
  activeCount: number;
  total: string;
  canWrite: boolean;
  createLabel: string;
  creating: boolean;
  onStartCreate: () => void;
  createForm: ReactNode;
  emptyMessage: string;
  hasActiveItems: boolean;
  activeRows: ReactNode;
  inactiveLabel: string;
  inactiveCount: number;
  inactiveOpen: boolean;
  onToggleInactive: () => void;
  inactiveRows: ReactNode;
}

function EntityColumn({
  showHeader,
  title,
  icon,
  activeCount,
  total,
  canWrite,
  createLabel,
  creating,
  onStartCreate,
  createForm,
  emptyMessage,
  hasActiveItems,
  activeRows,
  inactiveLabel,
  inactiveCount,
  inactiveOpen,
  onToggleInactive,
  inactiveRows,
}: EntityColumnProps) {
  const { t } = useTranslation();
  const inactiveRegionId = useId();

  return (
    <PageSection
      title={
        showHeader ? (
          <div className="flex items-center gap-2 min-w-0">
            {icon}
            <CardTitle>{title}</CardTitle>
            <Badge className="tabular-nums">{t('data.accounts.activeCount', { count: activeCount })}</Badge>
          </div>
        ) : undefined
      }
      aside={showHeader ? total : undefined}
    >
      {canWrite && (
        <div className="border-b border-border">
          {creating ? (
            createForm
          ) : (
            <button
              type="button"
              onClick={onStartCreate}
              className="w-full flex items-center gap-2 px-3.5 md:px-4 min-h-11 md:min-h-10 text-sm font-medium text-accent hover:bg-surface-hover active:bg-surface-hover transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/60"
            >
              <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{createLabel}</span>
            </button>
          )}
        </div>
      )}

      {hasActiveItems ? (
        <ul className="divide-y divide-border">{activeRows}</ul>
      ) : (
        <p className="px-3.5 md:px-4 py-5 text-sm text-fg-muted">{emptyMessage}</p>
      )}

      {inactiveCount > 0 && (
        <div className="border-t border-border">
          <button
            type="button"
            aria-expanded={inactiveOpen}
            aria-controls={inactiveRegionId}
            onClick={onToggleInactive}
            className="w-full flex items-center gap-2 px-3.5 md:px-4 min-h-11 md:min-h-9 bg-surface-subtle text-xs font-medium text-fg-muted hover:text-fg hover:bg-surface-hover transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/60"
          >
            <ChevronDown
              className={cn('h-3.5 w-3.5 shrink-0 transition-transform duration-150', !inactiveOpen && '-rotate-90')}
              aria-hidden="true"
            />
            <span>{inactiveLabel}</span>
            <span className="inline-flex items-center justify-center min-w-5 h-5 px-1.5 rounded-full bg-surface-hover text-[11px] font-semibold tabular-nums text-fg-muted">
              {inactiveCount}
            </span>
          </button>
          {inactiveOpen && (
            <ul id={inactiveRegionId} className="divide-y divide-border border-t border-border">
              {inactiveRows}
            </ul>
          )}
        </div>
      )}
    </PageSection>
  );
}

interface AccountCreateForm {
  name: string;
  currency: string;
  note: string;
}

function AccountCreateCard({
  baseCurrency,
  currencies,
  onClose,
}: {
  baseCurrency: string;
  currencies: readonly string[];
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const { selectedFileId } = usePortfolio();
  const mutation = useDataChangesMutation();
  const cardRef = useRef<HTMLDivElement>(null);

  const stored = useMemo<AccountCreateForm>(
    () => ({ name: '', currency: baseCurrency, note: '' }),
    [baseCurrency],
  );
  const draft = useDraft<AccountCreateForm>(`folio.draft.${selectedFileId}.account.${NEW_ACCOUNT}`, stored);
  const v = draft.values;
  useReportUnsavedEdits(draft.dirty);

  useScrollIntoViewOnMount(cardRef);

  const canSave = v.name.trim().length > 0;
  const submit = () => {
    const input: Record<string, unknown> = {
      name: v.name.trim(),
      currency: v.currency,
    };
    if (v.note.trim()) input.note = v.note.trim();
    draft.save(mutation, [{ op: 'account.create', input }], { onSuccess: onClose });
  };

  return (
    <div ref={cardRef} className="border-l-2 border-l-accent bg-accent/[0.04] px-3.5 py-3.5 md:px-4 md:py-4">
      <div className="flex items-center gap-2 mb-3">
        <span className="h-7 w-7 shrink-0 rounded-lg bg-accent/15 text-accent flex items-center justify-center">
          <Wallet className="h-3.5 w-3.5" aria-hidden="true" />
        </span>
        <span className="text-sm font-semibold text-fg">{t('data.accounts.newAccount')}</span>
      </div>
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (!mutation.isPending && canSave) submit();
        }}
        className="space-y-3"
      >
        <div className="grid grid-cols-1 sm:grid-cols-[1fr_7.5rem] gap-3">
          <FormField label={t('data.accounts.name')}>
            {(field) => (
              <Input
                {...field}
                autoFocus
                value={v.name}
                maxLength={200}
                onChange={(e) => draft.set('name', e.target.value)}
              />
            )}
          </FormField>
          <FormField label={t('data.accounts.currency')}>
            {(field) => (
              <Select value={v.currency} onValueChange={(next) => draft.set('currency', next)}>
                <SelectTrigger {...field} className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {currencies.map((code) => (
                    <SelectItem key={code} value={code}>
                      {code}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </FormField>
        </div>
        <NoteField
          label={t('data.accounts.note')}
          value={v.note}
          placeholder={t('data.accounts.notePlaceholder')}
          onChange={(next) => draft.set('note', next)}
        />
        <MutationError mutation={mutation} />
        <div className="flex items-center justify-end gap-2 pt-1">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={mutation.isPending}
            onClick={() => {
              draft.reset();
              mutation.reset();
              onClose();
            }}
          >
            {t('data.cancel')}
          </Button>
          <Button type="submit" size="sm" busy={mutation.isPending} disabled={!canSave}>
            {t('data.create')}
          </Button>
        </div>
      </form>
    </div>
  );
}

interface DepotCreateForm {
  name: string;
  referenceAccountUuid: string;
  note: string;
}

function DepotCreateCard({
  accounts,
  onClose,
}: {
  accounts: readonly CashAccountSummary[];
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const { selectedFileId } = usePortfolio();
  const mutation = useDataChangesMutation();
  const cardRef = useRef<HTMLDivElement>(null);

  const activeChoices = useMemo(() => accounts.filter((a) => !a.retired), [accounts]);
  const stored = useMemo<DepotCreateForm>(
    () => ({
      name: '',
      referenceAccountUuid: activeChoices[0]?.uuid ?? NO_REFERENCE,
      note: '',
    }),
    [activeChoices],
  );
  const draft = useDraft<DepotCreateForm>(`folio.draft.${selectedFileId}.account.${NEW_DEPOT}`, stored);
  const v = draft.values;
  useReportUnsavedEdits(draft.dirty);

  useScrollIntoViewOnMount(cardRef);

  const canSave = v.name.trim().length > 0;
  const submit = () => {
    const ref = v.referenceAccountUuid === NO_REFERENCE ? undefined : v.referenceAccountUuid;
    const input: Record<string, unknown> = { name: v.name.trim() };
    if (ref) input.referenceAccountUuid = ref;
    if (v.note.trim()) input.note = v.note.trim();
    draft.save(mutation, [{ op: 'depot.create', input }], { onSuccess: onClose });
  };

  return (
    <div ref={cardRef} className="border-l-2 border-l-accent bg-accent/[0.04] px-3.5 py-3.5 md:px-4 md:py-4">
      <div className="flex items-center gap-2 mb-3">
        <span className="h-7 w-7 shrink-0 rounded-lg bg-accent/15 text-accent flex items-center justify-center">
          <Briefcase className="h-3.5 w-3.5" aria-hidden="true" />
        </span>
        <span className="text-sm font-semibold text-fg">{t('data.accounts.newDepot')}</span>
      </div>
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (!mutation.isPending && canSave) submit();
        }}
        className="space-y-3"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <FormField label={t('data.accounts.name')}>
            {(field) => (
              <Input
                {...field}
                autoFocus
                value={v.name}
                maxLength={200}
                onChange={(e) => draft.set('name', e.target.value)}
              />
            )}
          </FormField>
          <FormField label={t('accounts.referenceAccount')}>
            {(field) => (
              <Select
                value={v.referenceAccountUuid}
                onValueChange={(next) => draft.set('referenceAccountUuid', next)}
              >
                <SelectTrigger {...field} className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NO_REFERENCE}>{t('data.accounts.noReference')}</SelectItem>
                  {activeChoices.map((a) => (
                    <SelectItem key={a.uuid} value={a.uuid}>
                      {a.name} · {a.currency}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </FormField>
        </div>
        <NoteField
          label={t('data.accounts.note')}
          value={v.note}
          placeholder={t('data.accounts.notePlaceholder')}
          onChange={(next) => draft.set('note', next)}
        />
        <MutationError mutation={mutation} />
        <div className="flex items-center justify-end gap-2 pt-1">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={mutation.isPending}
            onClick={() => {
              draft.reset();
              mutation.reset();
              onClose();
            }}
          >
            {t('data.cancel')}
          </Button>
          <Button type="submit" size="sm" busy={mutation.isPending} disabled={!canSave}>
            {t('data.create')}
          </Button>
        </div>
      </form>
    </div>
  );
}

interface AccountEditForm {
  name: string;
  currency: string;
  note: string;
  active: boolean;
}

function AccountAccordionRow({
  account,
  reportingCurrency,
  currencies,
  referencedByDepots,
  expanded,
  writeLock,
  onToggle,
  onClose,
}: {
  account: CashAccountSummary;
  reportingCurrency: string;
  currencies: readonly string[];
  referencedByDepots: readonly string[];
  expanded: boolean;
  writeLock: string | undefined;
  onToggle: () => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const { locale } = usePortfolio();
  const panelId = useId();
  const rowRef = useRef<HTMLLIElement>(null);

  useScrollIntoViewWhenExpanded(rowRef, expanded);

  const balanceStr = formatCurrency(account.balance, account.currency, locale);
  const reportingStr =
    account.currency !== reportingCurrency
      ? formatCurrency(account.balanceInReportingCurrency, reportingCurrency, locale)
      : undefined;

  const collapsedMeta = [
    account.currency,
    t('data.accounts.bookingsCount', { count: account.transactionCount }),
    account.note,
  ]
    .filter(Boolean)
    .join(' · ');

  const expandedMeta = [
    `${t('accounts.balance')} ${balanceStr}`,
    t('data.accounts.bookingsCount', { count: account.transactionCount }),
    referencedByDepots.length > 0
      ? t('data.accounts.refForDepots', { count: referencedByDepots.length })
      : account.transactionCount === 0
        ? t('data.accounts.currencyEditable')
        : null,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <li ref={rowRef} className={cn(expanded && 'border-l-2 border-l-accent bg-accent/[0.04]')}>
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls={panelId}
        onClick={onToggle}
        className={cn(
          'w-full flex items-center gap-3 px-3.5 md:px-4 py-2.5 min-h-[56px] text-left cursor-pointer transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/60',
          !expanded && 'hover:bg-surface-hover active:bg-surface-hover',
        )}
      >
        <span
          className={cn(
            'h-8 w-8 shrink-0 rounded-lg flex items-center justify-center',
            expanded ? 'bg-accent/15 text-accent' : 'bg-surface-hover text-fg-muted',
          )}
        >
          <Wallet className="h-4 w-4" aria-hidden="true" />
        </span>

        {expanded ? (
          <span className="min-w-0 flex-1">
            <span className="block text-xs font-semibold text-accent">{t('data.accounts.editAccount')}</span>
            <span className="block text-xs text-fg-muted tabular-nums truncate">{expandedMeta}</span>
          </span>
        ) : (
          <>
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-1.5 min-w-0">
                <span className={cn('text-sm font-medium truncate', account.retired ? 'text-fg-muted' : 'text-fg')}>
                  {account.name}
                </span>
                {account.retired && (
                  <Badge className="text-[10px] px-1.5 py-0 shrink-0">{t('accounts.retired')}</Badge>
                )}
              </span>
              <span className="block text-xs text-fg-muted tabular-nums truncate">{collapsedMeta}</span>
            </span>
            <span className="text-right shrink-0">
              <span
                className={cn(
                  'block text-sm font-semibold tabular-nums',
                  account.balance < 0 ? 'text-negative' : 'text-fg',
                )}
              >
                {balanceStr}
              </span>
              {reportingStr && <span className="block text-[11px] tabular-nums text-fg-muted">{reportingStr}</span>}
            </span>
          </>
        )}

        <ChevronDown
          className={cn(
            'h-4 w-4 text-fg-subtle shrink-0 transition-transform duration-150',
            expanded && 'rotate-180 text-accent',
          )}
          aria-hidden="true"
        />
      </button>

      {expanded && (
        <div id={panelId} className="px-3.5 pb-4 pt-1 md:px-4">
          <AccountInlineEditor
            account={account}
            currencies={currencies}
            referencedByDepots={referencedByDepots}
            writeLock={writeLock}
            onClose={onClose}
          />
        </div>
      )}
    </li>
  );
}

function AccountInlineEditor({
  account,
  currencies,
  referencedByDepots,
  writeLock,
  onClose,
}: {
  account: CashAccountSummary;
  currencies: readonly string[];
  referencedByDepots: readonly string[];
  writeLock: string | undefined;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const { selectedFileId } = usePortfolio();
  const saveMutation = useDataChangesMutation();
  const deleteMutation = useDataChangesMutation();
  const [confirmDelete, setConfirmDelete] = useState(false);

  const stored = useMemo<AccountEditForm>(
    () => ({
      name: account.name,
      currency: account.currency,
      note: account.note ?? '',
      active: !account.retired,
    }),
    [account.name, account.currency, account.note, account.retired],
  );
  const draft = useDraft<AccountEditForm>(`folio.draft.${selectedFileId}.account.${account.uuid}`, stored);
  const v = draft.values;
  useReportUnsavedEdits(draft.dirty);

  const currencyLocked = account.transactionCount > 0;
  const deleteDisabledReason =
    account.transactionCount > 0
      ? t('data.accounts.deleteLockedBookings', { count: account.transactionCount })
      : referencedByDepots.length > 0
        ? t('data.accounts.deleteLockedReference', { depot: referencedByDepots[0] })
        : null;

  const lockHint =
    currencyLocked && referencedByDepots.length > 0
      ? t('data.accounts.lockedAccountBookingsAndRef', { count: account.transactionCount })
      : currencyLocked
        ? t('data.accounts.lockedAccountBookings', { count: account.transactionCount })
        : referencedByDepots.length > 0
          ? t('data.accounts.lockedAccountRef', { depot: referencedByDepots[0] })
          : !v.active
            ? t('data.accounts.inactiveKeepHistory')
            : null;

  const canSave = v.name.trim().length > 0;

  const save = () => {
    const c = draft.changed;
    const input: Record<string, unknown> = { uuid: account.uuid };
    if (c.name !== undefined) input.name = v.name.trim();
    if (c.currency !== undefined && !currencyLocked) input.currency = v.currency;
    if (c.note !== undefined) input.note = v.note.trim();
    if (c.active !== undefined) input.retired = !v.active;
    const changes: Change[] = [{ op: 'account.update', input }];
    draft.save(saveMutation, changes, { onSuccess: onClose });
  };

  const guarded = useGuardedSave(draft, save);
  const saving = saveMutation.isPending || guarded.checking;

  const remove = () => {
    draft.save(deleteMutation, [{ op: 'account.delete', input: { uuid: account.uuid } }], {
      onSuccess: () => {
        setConfirmDelete(false);
        onClose();
      },
    });
  };

  return (
    <>
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (!writeLock && !saving && canSave && draft.dirty) guarded.save();
        }}
        className="space-y-3"
      >
        <fieldset disabled={Boolean(writeLock)} className="m-0 min-w-0 space-y-3 border-0 p-0">
          <div className="grid grid-cols-1 sm:grid-cols-[1fr_8rem] gap-3">
            <FormField label={t('data.accounts.name')}>
              {(field) => (
                <Input
                  {...field}
                  value={v.name}
                  maxLength={200}
                  onChange={(e) => draft.set('name', e.target.value)}
                />
              )}
            </FormField>

            {currencyLocked ? (
              <FormField
                label={t('data.accounts.currency')}
                hint={t('data.accounts.currencyLockedHint', { count: account.transactionCount })}
              >
                {(field) => (
                  <div className="relative">
                    <Input {...field} value={v.currency} disabled className="pr-8 tabular-nums" />
                    <Lock
                      className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-fg-muted"
                      aria-hidden="true"
                    />
                  </div>
                )}
              </FormField>
            ) : (
              <FormField label={t('data.accounts.currency')}>
                {(field) => (
                  <Select
                    disabled={Boolean(writeLock)}
                    value={v.currency}
                    onValueChange={(next) => draft.set('currency', next)}
                  >
                    <SelectTrigger {...field} className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {currencies.map((code) => (
                        <SelectItem key={code} value={code}>
                          {code}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              </FormField>
            )}
          </div>

          <NoteField
            label={t('data.accounts.note')}
            value={v.note}
            placeholder={t('data.accounts.notePlaceholder')}
            onChange={(next) => draft.set('note', next)}
          />

          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
            <Switch
              checked={v.active}
              disabled={Boolean(writeLock)}
              onCheckedChange={(next) => draft.set('active', next)}
              label={t('data.accounts.active')}
            />
            {lockHint && (
              <p className="inline-flex items-center gap-1.5 text-xs text-fg-muted tabular-nums">
                {(currencyLocked || referencedByDepots.length > 0) && (
                  <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                )}
                <span>{lockHint}</span>
              </p>
            )}
          </div>
        </fieldset>

        {!writeLock && <DraftConflict className="mt-3" guard={draft} saving={saving} canSave={canSave} onSaveAnyway={save} />}
        <MutationError mutation={saveMutation} />

        {!writeLock && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
            <Button
              type="button"
              variant="danger"
              size="sm"
              disabled={Boolean(deleteDisabledReason) || saving}
              title={deleteDisabledReason ?? undefined}
              onClick={() => {
                deleteMutation.reset();
                setConfirmDelete(true);
              }}
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              {t('data.delete')}
            </Button>

            <div className="flex items-center gap-2 ml-auto">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={saving}
                onClick={() => {
                  draft.reset();
                  saveMutation.reset();
                  onClose();
                }}
              >
                {t('data.cancel')}
              </Button>
              <Button
                type="submit"
                size="sm"
                busy={saving}
                disabled={!canSave || !draft.dirty}
              >
                {t('data.save')}
              </Button>
            </div>
          </div>
        )}
      </form>

      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={t('data.accounts.deleteTitle', { name: stored.name })}
        description={t('data.accounts.deleteText')}
        confirmLabel={t('data.delete')}
        cancelLabel={t('data.cancel')}
        tone="danger"
        busy={deleteMutation.isPending}
        error={deleteMutation.error}
        onConfirm={remove}
      />
    </>
  );
}

interface DepotEditForm {
  name: string;
  referenceAccountUuid: string;
  note: string;
  active: boolean;
}

function DepotAccordionRow({
  depot,
  reportingCurrency,
  accounts,
  referenceAccountName,
  expanded,
  writeLock,
  onToggle,
  onClose,
}: {
  depot: PortfolioAccountSummary;
  reportingCurrency: string;
  accounts: readonly CashAccountSummary[];
  referenceAccountName?: string;
  expanded: boolean;
  writeLock: string | undefined;
  onToggle: () => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const { locale } = usePortfolio();
  const panelId = useId();
  const rowRef = useRef<HTMLLIElement>(null);

  useScrollIntoViewWhenExpanded(rowRef, expanded);

  const marketValueStr = formatCurrency(depot.marketValue, reportingCurrency, locale);

  const collapsedMeta = [
    t('accounts.positionsCount', { count: depot.positionsCount }),
    t('data.accounts.bookingsCount', { count: depot.transactionCount }),
    referenceAccountName,
  ]
    .filter(Boolean)
    .join(' · ');

  const expandedMeta = [
    `${t('accounts.marketValue')} ${marketValueStr}`,
    t('accounts.positionsCount', { count: depot.positionsCount }),
    t('data.accounts.bookingsCount', { count: depot.transactionCount }),
  ].join(' · ');

  return (
    <li ref={rowRef} className={cn(expanded && 'border-l-2 border-l-accent bg-accent/[0.04]')}>
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls={panelId}
        onClick={onToggle}
        className={cn(
          'w-full flex items-center gap-3 px-3.5 md:px-4 py-2.5 min-h-[56px] text-left cursor-pointer transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/60',
          !expanded && 'hover:bg-surface-hover active:bg-surface-hover',
        )}
      >
        <span
          className={cn(
            'h-8 w-8 shrink-0 rounded-lg flex items-center justify-center',
            expanded ? 'bg-accent/15 text-accent' : 'bg-surface-hover text-fg-muted',
          )}
        >
          <Briefcase className="h-4 w-4" aria-hidden="true" />
        </span>

        {expanded ? (
          <span className="min-w-0 flex-1">
            <span className="block text-xs font-semibold text-accent">{t('data.accounts.editDepot')}</span>
            <span className="block text-xs text-fg-muted tabular-nums truncate">{expandedMeta}</span>
          </span>
        ) : (
          <>
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-1.5 min-w-0">
                <span className={cn('text-sm font-medium truncate', depot.retired ? 'text-fg-muted' : 'text-fg')}>
                  {depot.name}
                </span>
                {depot.retired && (
                  <Badge className="text-[10px] px-1.5 py-0 shrink-0">{t('accounts.retired')}</Badge>
                )}
              </span>
              <span className="block text-xs text-fg-muted tabular-nums truncate">{collapsedMeta}</span>
            </span>
            <span className="text-right shrink-0">
              <span className="block text-sm font-semibold tabular-nums text-fg">{marketValueStr}</span>
            </span>
          </>
        )}

        <ChevronDown
          className={cn(
            'h-4 w-4 text-fg-subtle shrink-0 transition-transform duration-150',
            expanded && 'rotate-180 text-accent',
          )}
          aria-hidden="true"
        />
      </button>

      {expanded && (
        <div id={panelId} className="px-3.5 pb-4 pt-1 md:px-4">
          <DepotInlineEditor
            depot={depot}
            accounts={accounts}
            writeLock={writeLock}
            onClose={onClose}
          />
        </div>
      )}
    </li>
  );
}

function DepotInlineEditor({
  depot,
  accounts,
  writeLock,
  onClose,
}: {
  depot: PortfolioAccountSummary;
  accounts: readonly CashAccountSummary[];
  writeLock: string | undefined;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const { selectedFileId } = usePortfolio();
  const saveMutation = useDataChangesMutation();
  const deleteMutation = useDataChangesMutation();
  const [confirmDelete, setConfirmDelete] = useState(false);

  const stored = useMemo<DepotEditForm>(
    () => ({
      name: depot.name,
      referenceAccountUuid: depot.referenceAccountUuid ?? NO_REFERENCE,
      note: depot.note ?? '',
      active: !depot.retired,
    }),
    [depot.name, depot.referenceAccountUuid, depot.note, depot.retired],
  );
  const draft = useDraft<DepotEditForm>(`folio.draft.${selectedFileId}.account.${depot.uuid}`, stored);
  const v = draft.values;
  useReportUnsavedEdits(draft.dirty);

  const referenceChoices = useMemo(
    () => accounts.filter((a) => !a.retired || a.uuid === v.referenceAccountUuid),
    [accounts, v.referenceAccountUuid],
  );

  const deleteDisabledReason =
    depot.transactionCount > 0
      ? t('data.accounts.deleteLockedBookings', { count: depot.transactionCount })
      : null;

  const lockHint =
    depot.transactionCount > 0
      ? t('data.accounts.lockedDepotBookings', { count: depot.transactionCount })
      : !v.active
        ? t('data.accounts.inactiveKeepHistory')
        : null;

  const canSave = v.name.trim().length > 0;

  const save = () => {
    const c = draft.changed;
    const ref = v.referenceAccountUuid === NO_REFERENCE ? undefined : v.referenceAccountUuid;
    const input: Record<string, unknown> = { uuid: depot.uuid };
    if (c.name !== undefined) input.name = v.name.trim();
    if (c.referenceAccountUuid !== undefined && ref) input.referenceAccountUuid = ref;
    if (c.note !== undefined) input.note = v.note.trim();
    if (c.active !== undefined) input.retired = !v.active;
    const changes: Change[] = [{ op: 'depot.update', input }];
    draft.save(saveMutation, changes, { onSuccess: onClose });
  };

  const guarded = useGuardedSave(draft, save);
  const saving = saveMutation.isPending || guarded.checking;

  const remove = () => {
    draft.save(deleteMutation, [{ op: 'depot.delete', input: { uuid: depot.uuid } }], {
      onSuccess: () => {
        setConfirmDelete(false);
        onClose();
      },
    });
  };

  return (
    <>
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (!writeLock && !saving && canSave && draft.dirty) guarded.save();
        }}
        className="space-y-3"
      >
        <fieldset disabled={Boolean(writeLock)} className="m-0 min-w-0 space-y-3 border-0 p-0">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FormField label={t('data.accounts.name')}>
              {(field) => (
                <Input
                  {...field}
                  value={v.name}
                  maxLength={200}
                  onChange={(e) => draft.set('name', e.target.value)}
                />
              )}
            </FormField>

            <FormField label={t('accounts.referenceAccount')}>
              {(field) => (
                <Select
                  disabled={Boolean(writeLock)}
                  value={v.referenceAccountUuid}
                  onValueChange={(next) => draft.set('referenceAccountUuid', next)}
                >
                  <SelectTrigger {...field} className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {v.referenceAccountUuid === NO_REFERENCE && (
                      <SelectItem value={NO_REFERENCE}>{t('data.accounts.noReference')}</SelectItem>
                    )}
                    {referenceChoices.map((a) => (
                      <SelectItem key={a.uuid} value={a.uuid}>
                        {a.name} · {a.currency}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </FormField>
          </div>

          <NoteField
            label={t('data.accounts.note')}
            value={v.note}
            placeholder={t('data.accounts.notePlaceholder')}
            onChange={(next) => draft.set('note', next)}
          />

          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
            <Switch
              checked={v.active}
              disabled={Boolean(writeLock)}
              onCheckedChange={(next) => draft.set('active', next)}
              label={t('data.accounts.active')}
            />
            {lockHint && (
              <p className="inline-flex items-center gap-1.5 text-xs text-fg-muted tabular-nums">
                {depot.transactionCount > 0 && <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
                <span>{lockHint}</span>
              </p>
            )}
          </div>
        </fieldset>

        {!writeLock && <DraftConflict className="mt-3" guard={draft} saving={saving} canSave={canSave} onSaveAnyway={save} />}
        <MutationError mutation={saveMutation} />

        {!writeLock && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
            <Button
              type="button"
              variant="danger"
              size="sm"
              disabled={Boolean(deleteDisabledReason) || saving}
              title={deleteDisabledReason ?? undefined}
              onClick={() => {
                deleteMutation.reset();
                setConfirmDelete(true);
              }}
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              {t('data.delete')}
            </Button>

            <div className="flex items-center gap-2 ml-auto">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={saving}
                onClick={() => {
                  draft.reset();
                  saveMutation.reset();
                  onClose();
                }}
              >
                {t('data.cancel')}
              </Button>
              <Button
                type="submit"
                size="sm"
                busy={saving}
                disabled={!canSave || !draft.dirty}
              >
                {t('data.save')}
              </Button>
            </div>
          </div>
        )}
      </form>

      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={t('data.accounts.deleteTitle', { name: stored.name })}
        description={t('data.accounts.deleteText')}
        confirmLabel={t('data.delete')}
        cancelLabel={t('data.cancel')}
        tone="danger"
        busy={deleteMutation.isPending}
        error={deleteMutation.error}
        onConfirm={remove}
      />
    </>
  );
}

function useScrollIntoViewWhenExpanded(ref: React.RefObject<HTMLElement | null>, expanded: boolean) {
  useEffect(() => {
    if (!expanded || !ref.current) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    ref.current.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'nearest' });
  }, [expanded, ref]);
}

function useScrollIntoViewOnMount(ref: React.RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (!ref.current) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    ref.current.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'nearest' });
  }, [ref]);
}
