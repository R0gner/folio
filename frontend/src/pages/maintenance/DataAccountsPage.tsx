import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { Briefcase, ChevronDown, Lock, Plus, Wallet, type LucideIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type {
  AccountsResponse,
  CashAccountSummary,
  Change,
  PortfolioAccountSummary,
} from '@/api/types';
import { Page, PageSection } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { EditorPane, FieldRow, NoteField } from '@/components/maintenance/MaskLayout';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { CardTitle } from '@/components/ui/Card';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Fab, FabSpacer, PrimaryAction } from '@/components/ui/Fab';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Notice } from '@/components/ui/Notice';
import { PageTabs, TabPanel } from '@/components/ui/PageTabs';
import { ListSkeleton, QueryState } from '@/components/ui/QueryState';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/Select';
import { Switch } from '@/components/ui/Switch';
import { useDraft } from '@/hooks/useDraft';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useAccountsQuery, useDataChangesMutation, useWriteLockReason } from '@/hooks/useQueries';
import { partitionAccounts } from '@/lib/accounts';
import { FROM_TABLET } from '@/lib/breakpoints';
import { cn } from '@/lib/cn';
import { currencyOptions } from '@/lib/currencies';
import { formatCurrency } from '@/lib/format';
import { OPENED_IN_PLACE, openedInPlace } from '@/lib/openedInPlace';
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
 * - New account / New depot are in the page header, on phones the `Fab` of the open tab; the form opens on top of its list.
 * - Deep links `/data/accounts/new-account`, `/data/accounts/new-depot`, `/data/accounts/:uuid`,
 *   `/data/accounts/account/:uuid`, and `/data/accounts/depot/:uuid` auto-open the matching card/row.
 */
export function DataAccountsPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { state } = useLocation();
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

  // The first form that opens adds a history entry, so Back closes it; closing it otherwise leaves that entry again.
  const openTarget = (next?: string) => {
    const inPlace = openedInPlace(state);
    if (!next && inPlace) navigate(-1);
    else navigate(dataAccountPath(next), { replace: Boolean(target), state: next && (!target || inPlace) ? OPENED_IN_PLACE : null });
  };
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

  const renderAccountsColumn = (showHeader: boolean, current: AccountsResponse) => (
    <EntityColumn
      showHeader={showHeader}
      title={t('accounts.cashAccounts')}
      icon={<Wallet className="h-4 w-4 text-fg-muted shrink-0" aria-hidden="true" />}
      activeCount={activeAccounts.length}
      totalLabel={t('accounts.cashTotal')}
      total={formatCurrency(current.activeCashTotal, current.currency, locale)}
      createForm={
        isCreatingAccount ? (
          <CreateCard icon={Wallet} title={t('data.accounts.newAccount')}>
            <AccountForm baseCurrency={baseCurrency} currencies={currencies} onClose={() => openTarget()} />
          </CreateCard>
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
      totalLabel={t('accounts.securitiesTotal')}
      total={formatCurrency(current.activeSecuritiesTotal, current.currency, locale)}
      createForm={
        isCreatingDepot ? (
          <CreateCard icon={Briefcase} title={t('data.accounts.newDepot')}>
            <DepotForm accounts={current.accounts} onClose={() => openTarget()} />
          </CreateCard>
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
        compact
        title={t('data.accounts.manage')}
        actions={
          <>
            <Button
              variant="secondary"
              size="sm"
              className="hidden md:inline-flex"
              onClick={() => openTarget(NEW_DEPOT)}
              disabled={Boolean(writeLock)}
              title={writeLock}
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              {t('data.accounts.newDepot')}
            </Button>
            <PrimaryAction
              label={t('data.accounts.newAccount')}
              onClick={() => openTarget(NEW_ACCOUNT)}
              disabled={Boolean(writeLock)}
              title={writeLock}
              fab={false}
            />
          </>
        }
      />
      {!target && (
        <Fab
          label={t(mobileTab === 'depots' ? 'data.accounts.newDepot' : 'data.accounts.newAccount')}
          onClick={() => openTarget(mobileTab === 'depots' ? NEW_DEPOT : NEW_ACCOUNT)}
          disabled={Boolean(writeLock)}
          title={writeLock}
        />
      )}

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
      {!target && <FabSpacer />}
    </Page>
  );
}

interface EntityColumnProps {
  showHeader: boolean;
  title: string;
  icon: ReactNode;
  activeCount: number;
  /** What the total says where it has no heading beside it (phones). */
  totalLabel: string;
  total: string;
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
  totalLabel,
  total,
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
      // Ends on the line of the amounts below, which have a chevron behind them.
      aside={showHeader ? <span className="pr-7 text-xs tabular-nums text-fg-muted">{total}</span> : undefined}
    >
      {!showHeader && hasActiveItems && (
        <div className="flex items-baseline justify-between gap-2 border-b border-border bg-surface-subtle py-2.5 pl-3.5 pr-[2.625rem] text-xs text-fg-muted">
          <span>{totalLabel}</span>
          <span className="tabular-nums">{total}</span>
        </div>
      )}
      {createForm && <div className="border-b border-border">{createForm}</div>}

      {hasActiveItems ? (
        <ul className={cn('divide-y divide-border', showHeader && !createForm && 'border-t border-border')}>{activeRows}</ul>
      ) : (
        <p className="px-3.5 md:px-5 py-5 text-sm text-fg-muted">{emptyMessage}</p>
      )}

      {inactiveCount > 0 && (
        <div className="border-t border-border">
          <button
            type="button"
            aria-expanded={inactiveOpen}
            aria-controls={inactiveRegionId}
            onClick={onToggleInactive}
            className="w-full flex items-center gap-2 px-3.5 md:px-5 min-h-11 md:min-h-9 bg-surface-subtle text-xs font-medium text-fg-muted hover:text-fg hover:bg-surface-hover transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/60"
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

/** The form of a new account or depot, unfolded on top of its list. */
function CreateCard({ icon: Icon, title, children }: { icon: LucideIcon; title: string; children: ReactNode }) {
  const cardRef = useRef<HTMLDivElement>(null);
  useScrollIntoViewWhenExpanded(cardRef, true);
  return (
    <div ref={cardRef} className="border-l-2 border-l-accent bg-accent/[0.04] px-3.5 py-3.5 md:px-5 md:py-4">
      <div className="flex items-center gap-2 mb-4">
        <span className="h-8 w-8 shrink-0 rounded-lg bg-accent/15 text-accent flex items-center justify-center">
          <Icon className="h-4 w-4" aria-hidden="true" />
        </span>
        <span className="text-sm font-semibold text-fg">{title}</span>
      </div>
      {children}
    </div>
  );
}

/** What cannot be changed any more and why, or what "inactive" means. */
function StateHint({ locked, children }: { locked: boolean; children: ReactNode }) {
  return (
    <p className="flex items-start gap-1.5 text-xs text-fg-muted tabular-nums">
      {locked && <Lock className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
      <span>{children}</span>
    </p>
  );
}

function AccountAccordionRow({
  account,
  reportingCurrency,
  currencies,
  referencedByDepots,
  expanded,
  onToggle,
  onClose,
}: {
  account: CashAccountSummary;
  reportingCurrency: string;
  currencies: readonly string[];
  referencedByDepots: readonly string[];
  expanded: boolean;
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

  return (
    <li ref={rowRef} className={cn(expanded && 'border-l-2 border-l-accent bg-accent/[0.04]')}>
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls={panelId}
        onClick={onToggle}
        className={cn(
          'w-full flex items-center gap-3 px-3.5 md:px-5 py-2.5 min-h-[56px] text-left cursor-pointer transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/60',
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

        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5 min-w-0">
            <span className={cn('text-sm font-medium line-clamp-2 break-words', account.retired ? 'text-fg-muted' : 'text-fg')}>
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

        <ChevronDown
          className={cn(
            'h-4 w-4 text-fg-subtle shrink-0 transition-transform duration-150',
            expanded && 'rotate-180 text-accent',
          )}
          aria-hidden="true"
        />
      </button>

      {expanded && (
        <div id={panelId} className="px-3.5 pb-4 pt-1 md:px-5">
          <AccountForm
            account={account}
            currencies={currencies}
            referencedByDepots={referencedByDepots}
            onClose={onClose}
          />
        </div>
      )}
    </li>
  );
}

interface AccountValues {
  name: string;
  currency: string;
  note: string;
  active: boolean;
}

/** The form of a cash account, unfolded in its row; without `account` it creates one. */
function AccountForm({
  account,
  baseCurrency = '',
  currencies,
  referencedByDepots = [],
  onClose,
}: {
  account?: CashAccountSummary;
  /** Preselected currency of a new account. */
  baseCurrency?: string;
  currencies: readonly string[];
  referencedByDepots?: readonly string[];
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const { selectedFileId } = usePortfolio();
  const saveMutation = useDataChangesMutation();
  const deleteMutation = useDataChangesMutation();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const isNew = !account;

  const stored = useMemo<AccountValues>(
    () => ({
      name: account?.name ?? '',
      currency: account?.currency ?? baseCurrency,
      note: account?.note ?? '',
      active: !account?.retired,
    }),
    [account?.name, account?.currency, account?.note, account?.retired, baseCurrency],
  );
  const draft = useDraft<AccountValues>(`folio.draft.${selectedFileId}.account.${account?.uuid ?? NEW_ACCOUNT}`, stored);
  const v = draft.values;

  const count = account?.transactionCount ?? 0;
  const currencyLocked = count > 0;
  const depot = referencedByDepots[0];
  const deleteLocked = currencyLocked
    ? t('data.accounts.deleteLockedBookings', { count })
    : depot
      ? t('data.accounts.deleteLockedReference', { depot })
      : null;
  const lockHint =
    currencyLocked && depot
      ? t('data.accounts.lockedAccountBookingsAndRef', { count })
      : currencyLocked
        ? t('data.accounts.lockedAccountBookings', { count })
        : depot
          ? t('data.accounts.lockedAccountRef', { depot })
          : null;

  const save = () => {
    const note = v.note.trim();
    let change: Change;
    if (isNew) {
      change = { op: 'account.create', input: { name: v.name.trim(), currency: v.currency, ...(note && { note }) } };
    } else {
      const c = draft.changed;
      const input: Record<string, unknown> = { uuid: account.uuid };
      if (c.name !== undefined) input.name = v.name.trim();
      if (c.currency !== undefined && !currencyLocked) input.currency = v.currency;
      if (c.note !== undefined) input.note = note;
      if (c.active !== undefined) input.retired = !v.active;
      change = { op: 'account.update', input };
    }
    draft.save(saveMutation, [change], { onSuccess: onClose });
  };

  return (
    <>
      <EditorPane
        formId="account-editor"
        variant="inline"
        title={isNew ? t('data.accounts.newAccount') : stored.name}
        onSubmit={save}
        draft={draft}
        dirty={draft.dirty}
        isNew={isNew}
        saving={saveMutation.isPending}
        blocked={v.name.trim() ? undefined : t('data.missing', { field: t('data.accounts.name') })}
        onDiscard={() => {
          draft.reset();
          saveMutation.reset();
          if (isNew) onClose();
        }}
        onDelete={() => {
          deleteMutation.reset();
          setConfirmDelete(true);
        }}
        deleteLocked={deleteLocked}
        mutation={saveMutation}
      >
        <div className="grid gap-4 sm:grid-cols-[1fr_8rem]">
          <FormField label={t('data.accounts.name')}>
            {(field) => (
              <Input {...field} autoFocus={isNew} value={v.name} maxLength={200} onChange={(e) => draft.set('name', e.target.value)} />
            )}
          </FormField>
          <FormField label={t('data.accounts.currency')}>
            {(field) =>
              currencyLocked ? (
                <div className="relative">
                  <Input {...field} value={v.currency} disabled className="pr-8" />
                  <Lock
                    className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-fg-muted"
                    aria-hidden="true"
                  />
                </div>
              ) : (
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
              )
            }
          </FormField>
        </div>
        <NoteField
          label={t('data.accounts.note')}
          value={v.note}
          placeholder={t('data.accounts.notePlaceholder')}
          onChange={(next) => draft.set('note', next)}
        />
        {!isNew && <Switch checked={v.active} onCheckedChange={(next) => draft.set('active', next)} label={t('data.accounts.active')} />}
        {lockHint ? (
          <StateHint locked>{lockHint}</StateHint>
        ) : (
          !v.active && <StateHint locked={false}>{t('data.accounts.inactiveKeepHistory')}</StateHint>
        )}
      </EditorPane>
      <DeleteDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        name={stored.name}
        mutation={deleteMutation}
        onConfirm={() =>
          draft.save(deleteMutation, [{ op: 'account.delete', input: { uuid: account?.uuid } }], {
            onSuccess: () => {
              setConfirmDelete(false);
              onClose();
            },
          })
        }
      />
    </>
  );
}

function DeleteDialog({
  open,
  onOpenChange,
  name,
  mutation,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  name: string;
  mutation: { isPending: boolean; error: unknown };
  onConfirm: () => void;
}) {
  const { t } = useTranslation();
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('data.accounts.deleteTitle', { name })}
      description={t('data.accounts.deleteText')}
      confirmLabel={t('data.delete')}
      cancelLabel={t('data.cancel')}
      tone="danger"
      busy={mutation.isPending}
      error={mutation.error}
      onConfirm={onConfirm}
    />
  );
}

function DepotAccordionRow({
  depot,
  reportingCurrency,
  accounts,
  referenceAccountName,
  expanded,
  onToggle,
  onClose,
}: {
  depot: PortfolioAccountSummary;
  reportingCurrency: string;
  accounts: readonly CashAccountSummary[];
  referenceAccountName?: string;
  expanded: boolean;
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

  return (
    <li ref={rowRef} className={cn(expanded && 'border-l-2 border-l-accent bg-accent/[0.04]')}>
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls={panelId}
        onClick={onToggle}
        className={cn(
          'w-full flex items-center gap-3 px-3.5 md:px-5 py-2.5 min-h-[56px] text-left cursor-pointer transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/60',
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

        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5 min-w-0">
            <span className={cn('text-sm font-medium line-clamp-2 break-words', depot.retired ? 'text-fg-muted' : 'text-fg')}>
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

        <ChevronDown
          className={cn(
            'h-4 w-4 text-fg-subtle shrink-0 transition-transform duration-150',
            expanded && 'rotate-180 text-accent',
          )}
          aria-hidden="true"
        />
      </button>

      {expanded && (
        <div id={panelId} className="px-3.5 pb-4 pt-1 md:px-5">
          <DepotForm
            depot={depot}
            accounts={accounts}
            onClose={onClose}
          />
        </div>
      )}
    </li>
  );
}

interface DepotValues {
  name: string;
  referenceAccountUuid: string;
  note: string;
  active: boolean;
}

/** The form of a securities depot, unfolded in its row; without `depot` it creates one. */
function DepotForm({
  depot,
  accounts,
  onClose,
}: {
  depot?: PortfolioAccountSummary;
  accounts: readonly CashAccountSummary[];
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const { selectedFileId } = usePortfolio();
  const saveMutation = useDataChangesMutation();
  const deleteMutation = useDataChangesMutation();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const isNew = !depot;

  const firstAccount = accounts.find((a) => !a.retired)?.uuid;
  const reference = (isNew ? firstAccount : depot.referenceAccountUuid) ?? NO_REFERENCE;
  const stored = useMemo<DepotValues>(
    () => ({
      name: depot?.name ?? '',
      referenceAccountUuid: reference,
      note: depot?.note ?? '',
      active: !depot?.retired,
    }),
    [depot?.name, reference, depot?.note, depot?.retired],
  );
  const draft = useDraft<DepotValues>(`folio.draft.${selectedFileId}.account.${depot?.uuid ?? NEW_DEPOT}`, stored);
  const v = draft.values;

  const referenceChoices = useMemo(
    () => accounts.filter((a) => !a.retired || a.uuid === v.referenceAccountUuid),
    [accounts, v.referenceAccountUuid],
  );
  const count = depot?.transactionCount ?? 0;

  const save = () => {
    const note = v.note.trim();
    const ref = v.referenceAccountUuid === NO_REFERENCE ? undefined : v.referenceAccountUuid;
    let change: Change;
    if (isNew) {
      change = {
        op: 'depot.create',
        input: { name: v.name.trim(), ...(ref && { referenceAccountUuid: ref }), ...(note && { note }) },
      };
    } else {
      const c = draft.changed;
      const input: Record<string, unknown> = { uuid: depot.uuid };
      if (c.name !== undefined) input.name = v.name.trim();
      if (c.referenceAccountUuid !== undefined && ref) input.referenceAccountUuid = ref;
      if (c.note !== undefined) input.note = note;
      if (c.active !== undefined) input.retired = !v.active;
      change = { op: 'depot.update', input };
    }
    draft.save(saveMutation, [change], { onSuccess: onClose });
  };

  return (
    <>
      <EditorPane
        formId="depot-editor"
        variant="inline"
        title={isNew ? t('data.accounts.newDepot') : stored.name}
        onSubmit={save}
        draft={draft}
        dirty={draft.dirty}
        isNew={isNew}
        saving={saveMutation.isPending}
        blocked={v.name.trim() ? undefined : t('data.missing', { field: t('data.accounts.name') })}
        onDiscard={() => {
          draft.reset();
          saveMutation.reset();
          if (isNew) onClose();
        }}
        onDelete={() => {
          deleteMutation.reset();
          setConfirmDelete(true);
        }}
        deleteLocked={count > 0 ? t('data.accounts.deleteLockedBookings', { count }) : null}
        mutation={saveMutation}
      >
        <FieldRow>
          <FormField label={t('data.accounts.name')}>
            {(field) => (
              <Input {...field} autoFocus={isNew} value={v.name} maxLength={200} onChange={(e) => draft.set('name', e.target.value)} />
            )}
          </FormField>
          <FormField label={t('accounts.referenceAccount')}>
            {(field) => (
              <Select value={v.referenceAccountUuid} onValueChange={(next) => draft.set('referenceAccountUuid', next)}>
                <SelectTrigger {...field} className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {/* A stored reference can be changed, not taken away. */}
                  {(isNew || v.referenceAccountUuid === NO_REFERENCE) && (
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
        </FieldRow>
        <NoteField
          label={t('data.accounts.note')}
          value={v.note}
          placeholder={t('data.accounts.notePlaceholder')}
          onChange={(next) => draft.set('note', next)}
        />
        {!isNew && <Switch checked={v.active} onCheckedChange={(next) => draft.set('active', next)} label={t('data.accounts.active')} />}
        {count > 0 ? (
          <StateHint locked>{t('data.accounts.lockedDepotBookings', { count })}</StateHint>
        ) : (
          !v.active && <StateHint locked={false}>{t('data.accounts.inactiveKeepHistory')}</StateHint>
        )}
      </EditorPane>
      <DeleteDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        name={stored.name}
        mutation={deleteMutation}
        onConfirm={() =>
          draft.save(deleteMutation, [{ op: 'depot.delete', input: { uuid: depot?.uuid } }], {
            onSuccess: () => {
              setConfirmDelete(false);
              onClose();
            },
          })
        }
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
