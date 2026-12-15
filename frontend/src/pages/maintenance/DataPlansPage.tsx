import { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Play } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { AccountsResponse, Change, InstrumentsResponse, PlanState } from '@/api/types';
import { AccountSelect, EditorPane, FieldRow, MaskLayout, NoteField, NumberField } from '@/components/maintenance/MaskLayout';
import { Page } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/Button';
import { DialogClose, ModalDialog } from '@/components/ui/Dialog';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Notice } from '@/components/ui/Notice';
import { PagedList } from '@/components/ui/PagedList';
import { ListSkeleton, MutationError } from '@/components/ui/QueryState';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/Select';
import { Switch } from '@/components/ui/Switch';
import { FabSpacer, PrimaryAction } from '@/components/ui/Fab';
import { useDraft } from '@/hooks/useDraft';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useAccountsQuery, useDataChangesMutation, useInstrumentsQuery, usePlansQuery, useWriteLockReason } from '@/hooks/useQueries';
import { formatNumberInput, parseNumber, parseWholeNumber } from '@/lib/numberInput';
import { formatCurrency, formatDate } from '@/lib/format';
import { dataPlanPath } from '@/lib/routes';

const NEW = 'new';
/** "No cash account" on a security plan: PP books deliveries instead of purchases. */
const NONE = '__none';
const PLAN_TYPES = ['PURCHASE_OR_DELIVERY', 'DEPOSIT', 'REMOVAL', 'INTEREST'] as const;
type PlanType = (typeof PLAN_TYPES)[number];

const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/**
 * Savings plans (PP investment plans): list on the left, the plan's editor on the right from 1024 px. No view
 * lists plans elsewhere, so the mask has its own entry in the Manage section. PP addresses plans by name.
 */
export function DataPlansPage({ creating = false }: { creating?: boolean }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { target: name } = useParams<{ target: string }>();
  const target = creating ? NEW : name;
  const plansQuery = usePlansQuery();
  const accountsQuery = useAccountsQuery();
  const instrumentsQuery = useInstrumentsQuery();
  const writeLock = useWriteLockReason();
  const open = (next?: string) => navigate(dataPlanPath(next), { replace: Boolean(target) });
  const create = () => navigate(dataPlanPath(undefined, true), { replace: Boolean(target) });

  const plans = plansQuery.data?.plans;
  const accounts = accountsQuery.data;
  const instruments = instrumentsQuery.data;
  const error = plansQuery.error ?? accountsQuery.error ?? instrumentsQuery.error;

  return (
    <Page>
      <PageHeader
        title={t('data.plans.title')}
        actionsLayout="inline"
        actions={
          <PrimaryAction label={t('data.plans.new')} onClick={create} disabled={Boolean(writeLock)} title={writeLock} fab={!target} />
        }
        className={target ? 'hidden lg:flex' : undefined}
      />
      {error ? (
        <MutationError mutation={{ isError: true, error }} />
      ) : plans && accounts && instruments ? (
        <MaskLayout
          selected={Boolean(target)}
          emptyHint={t('data.plans.selectHint')}
          list={<PlanList plans={plans} selected={creating ? undefined : target} onSelect={open} />}
          editor={
            target && (
              <PlanEditor
                key={target}
                target={target}
                plan={creating ? undefined : plans.find((p) => p.name === target)}
                plans={plans}
                accounts={accounts}
                instruments={instruments}
                onSaved={(name) => navigate(dataPlanPath(name), { replace: true })}
                onClosed={() => navigate(dataPlanPath(), { replace: true })}
              />
            )
          }
        />
      ) : (
        <ListSkeleton className="p-3.5" rows={4} />
      )}
      {!target && <FabSpacer />}
    </Page>
  );
}

function PlanList({ plans, selected, onSelect }: { plans: readonly PlanState[]; selected?: string; onSelect: (name: string) => void }) {
  const { t } = useTranslation();
  const { locale } = usePortfolio();
  const rows = useMemo(() => [...plans].sort((a, b) => a.name.localeCompare(b.name, locale)), [plans, locale]);
  const subtitle = (p: PlanState) =>
    [p.securityName ?? t(`data.plans.types.${p.type}`, { defaultValue: p.type }), interval(p, t)].join(' · ');
  const amount = (p: PlanState) => formatCurrency(p.amount, p.currency, locale);
  return (
    <PagedList
      rows={rows}
      rowType="object"
      getRowKey={(p) => p.name}
      onRowClick={(p) => onSelect(p.name)}
      getRowAriaLabel={(p) => `${p.name} ${subtitle(p)} ${amount(p)}`}
      getRowClassName={(p) => (p.name === selected ? 'bg-accent/10' : undefined)}
      emptyTitle={t('data.plans.none')}
      columns={[
        {
          id: 'name',
          header: t('data.plans.name'),
          fill: true,
          cell: (p) => (
            <>
              <div className="font-medium text-fg truncate">{p.name}</div>
              <div className="text-[11px] text-fg-muted truncate">{subtitle(p)}</div>
            </>
          ),
        },
        {
          id: 'amount',
          header: t('data.plans.amount'),
          align: 'right',
          cellClassName: 'tabular-nums',
          cell: (p) => amount(p),
        },
      ]}
    />
  );
}

function interval(p: Pick<PlanState, 'intervalMonths' | 'intervalWeeks'>, t: (key: string, options?: Record<string, unknown>) => string) {
  return p.intervalWeeks ? t('data.plans.everyWeeks', { count: p.intervalWeeks }) : t('data.plans.everyMonths', { count: p.intervalMonths ?? 1 });
}

interface PlanValues {
  name: string;
  type: PlanType;
  securityUuid: string;
  portfolioUuid: string;
  accountUuid: string;
  start: string;
  unit: 'months' | 'weeks';
  every: string;
  amount: string;
  fees: string;
  taxes: string;
  autoGenerate: boolean;
  note: string;
}

function PlanEditor({
  target,
  plan,
  plans,
  accounts,
  instruments,
  onSaved,
  onClosed,
}: {
  target: string;
  plan?: PlanState;
  plans: readonly PlanState[];
  accounts: AccountsResponse;
  instruments: InstrumentsResponse;
  onSaved: (name: string) => void;
  onClosed: () => void;
}) {
  const { t } = useTranslation();
  const { selectedFileId, locale } = usePortfolio();
  const mutation = useDataChangesMutation();
  const execute = useDataChangesMutation();
  const writeLock = useWriteLockReason();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [booked, setBooked] = useState<number | null>(null);
  const isNew = !plan && target === NEW;

  const firstDepot = accounts.portfolios.find((p) => !p.retired);
  const stored = useMemo<PlanValues>(
    () => ({
      name: plan?.name ?? '',
      type: (plan?.type as PlanType | undefined) ?? 'PURCHASE_OR_DELIVERY',
      securityUuid: plan?.securityUuid ?? '',
      portfolioUuid: plan?.portfolioUuid ?? firstDepot?.uuid ?? '',
      accountUuid: plan ? (plan.accountUuid ?? NONE) : (firstDepot?.referenceAccountUuid ?? ''),
      start: plan?.start ?? todayIso(),
      unit: plan?.intervalWeeks ? 'weeks' : 'months',
      every: String(plan?.intervalWeeks ?? plan?.intervalMonths ?? 1),
      amount: formatNumberInput(plan?.amount, locale, 2),
      fees: formatNumberInput(plan?.fees || null, locale, 2),
      taxes: formatNumberInput(plan?.taxes || null, locale, 2),
      autoGenerate: plan?.autoGenerate ?? false,
      note: plan?.note ?? '',
    }),
    [plan, firstDepot, locale],
  );
  const draft = useDraft<PlanValues>(`folio.draft.${selectedFileId}.plan.${locale}.${target}`, stored);
  const v = draft.values;

  if (!isNew && !plan) {
    return <MutationError mutation={{ isError: true, error: new Error(t('data.plans.notFound')) }} />;
  }

  const securityPlan = v.type === 'PURCHASE_OR_DELIVERY';
  const every = parseWholeNumber(v.every);
  const everyOk = every !== null && every >= 1 && every <= (v.unit === 'weeks' ? 52 : 12);
  const amount = parseNumber(v.amount, locale);
  const fees = v.fees.trim() ? parseNumber(v.fees, locale) : 0;
  const taxes = v.taxes.trim() ? parseNumber(v.taxes, locale) : 0;
  const nameTaken = plans.some((p) => p !== plan && p.name.toLowerCase() === v.name.trim().toLowerCase());
  const canSave =
    Boolean(v.name.trim()) &&
    !nameTaken &&
    Boolean(v.start) &&
    everyOk &&
    amount !== null &&
    amount > 0 &&
    fees !== null &&
    taxes !== null &&
    (securityPlan ? Boolean(v.securityUuid && v.portfolioUuid) : Boolean(v.accountUuid && v.accountUuid !== NONE));

  const active = <T extends { uuid: string; retired: boolean }>(items: readonly T[], selected: string) =>
    items.filter((i) => !i.retired || i.uuid === selected);
  const securities = [...instruments.instruments].sort((a, b) => a.name.localeCompare(b.name, locale));
  const security = instruments.instruments.find((i) => i.uuid === v.securityUuid);
  const account = accounts.accounts.find((a) => a.uuid === v.accountUuid);
  // A delivery plan (no account) books in the depot's reference account currency, like the server (#509).
  const depotAccount = accounts.accounts.find((a) => a.uuid === accounts.portfolios.find((p) => p.uuid === v.portfolioUuid)?.referenceAccountUuid);
  const currency = securityPlan && (!account || v.accountUuid === NONE) ? (depotAccount?.currency ?? security?.currency) : account?.currency;

  const save = () => {
    const accountUuid = v.accountUuid === NONE ? '' : v.accountUuid;
    const intervalInput = v.unit === 'weeks' ? { intervalWeeks: every } : { intervalMonths: every };
    let change: Change;
    if (isNew) {
      change = {
        op: 'plan.create',
        input: {
          name: v.name.trim(),
          type: v.type,
          securityUuid: securityPlan ? v.securityUuid : undefined,
          portfolioUuid: securityPlan ? v.portfolioUuid : undefined,
          accountUuid: accountUuid || undefined,
          start: v.start,
          ...intervalInput,
          amount,
          fees,
          taxes,
          autoGenerate: v.autoGenerate,
          note: v.note.trim() || undefined,
        },
      };
    } else {
      const c = draft.changed;
      const input: Record<string, unknown> = { name: target };
      if (c.name !== undefined) input.newName = v.name.trim();
      if (c.securityUuid !== undefined) input.securityUuid = v.securityUuid;
      if (c.portfolioUuid !== undefined) input.portfolioUuid = v.portfolioUuid;
      if (c.accountUuid !== undefined) input.accountUuid = accountUuid;
      if (c.start !== undefined) input.start = v.start;
      if (c.unit !== undefined || c.every !== undefined) Object.assign(input, intervalInput);
      if (c.amount !== undefined) input.amount = amount;
      if (c.fees !== undefined) input.fees = fees;
      if (c.taxes !== undefined) input.taxes = taxes;
      if (c.autoGenerate !== undefined) input.autoGenerate = v.autoGenerate;
      if (c.note !== undefined) input.note = v.note.trim();
      change = { op: 'plan.update', input };
    }
    mutation.mutate([change], {
      onSuccess: () => {
        draft.reset();
        onSaved(v.name.trim());
      },
    });
  };

  const due = plan?.nextExecution && plan.nextExecution <= todayIso();
  const runDue = () =>
    execute.mutate([{ op: 'plan.execute', input: { name: target } }], {
      onSuccess: (res) => {
        const created = (res.results[0]?.result as { createdUuids?: string[] } | null)?.createdUuids;
        setBooked(created?.length ?? 0);
      },
    });

  return (
    <>
      <EditorPane
        formId="plan-editor"
        title={isNew ? t('data.plans.new') : stored.name}
        subtitle={
          plan && (
            <p className="text-xs text-fg-muted mt-0.5">
              {[
                plan.nextExecution && t('data.plans.next', { date: formatDate(plan.nextExecution, locale) }),
                plan.lastExecution && t('data.plans.last', { date: formatDate(plan.lastExecution, locale) }),
                t('data.plans.bookings', { count: plan.transactionCount }),
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
          )
        }
        onSubmit={save}
        dirty={draft.dirty}
        isNew={isNew}
        saving={mutation.isPending}
        onDiscard={() => {
          draft.reset();
          mutation.reset();
          if (isNew) onClosed();
        }}
        onDelete={() => setConfirmDelete(true)}
        mutation={mutation}
        canSave={canSave}
        extraActions={
          plan &&
          !writeLock && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={!due || draft.dirty}
              busy={execute.isPending}
              onClick={runDue}
              title={due ? undefined : t('data.plans.nothingDue')}
            >
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
              {t('data.plans.execute')}
            </Button>
          )
        }
      >
        {booked !== null && (
          <Notice tone="success" onDismiss={() => setBooked(null)}>
            {t('data.plans.executed', { count: booked })}
          </Notice>
        )}
        <MutationError mutation={execute} />
        <FormField label={t('data.plans.name')} error={nameTaken ? t('data.plans.nameTaken') : null}>
          {(f) => <Input {...f} autoFocus={isNew} maxLength={200} autoComplete="off" value={v.name} onChange={(e) => draft.set('name', e.target.value)} />}
        </FormField>
        {isNew && (
          <FormField label={t('data.plans.type')}>
            {(f) => (
              <Select value={v.type} onValueChange={(next) => draft.set('type', next as PlanType)}>
                <SelectTrigger {...f} className="w-full h-9 text-sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PLAN_TYPES.map((type) => (
                    <SelectItem key={type} value={type}>
                      {t(`data.plans.types.${type}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </FormField>
        )}
        {securityPlan && (
          <AccountSelect
            label={t('transactions.security')}
            value={v.securityUuid}
            onChange={(next) => draft.set('securityUuid', next)}
            options={active(securities, v.securityUuid).map((s) => ({ uuid: s.uuid, name: s.name, currency: s.currency ?? undefined }))}
            withCurrency
          />
        )}
        <FieldRow>
          {securityPlan && (
            <AccountSelect
              label={t('transactions.portfolio')}
              value={v.portfolioUuid}
              onChange={(next) => {
                draft.set('portfolioUuid', next);
                const reference = accounts.portfolios.find((p) => p.uuid === next)?.referenceAccountUuid;
                if (reference && v.accountUuid !== NONE) draft.set('accountUuid', reference);
              }}
              options={active(accounts.portfolios, v.portfolioUuid)}
            />
          )}
          <AccountSelect
            label={securityPlan ? t('data.transactions.counterAccount') : t('transactions.cashAccount')}
            value={v.accountUuid}
            onChange={(next) => draft.set('accountUuid', next)}
            options={[
              ...(securityPlan ? [{ uuid: NONE, name: t('data.plans.delivery') }] : []),
              ...active(accounts.accounts, v.accountUuid === NONE ? '' : v.accountUuid),
            ]}
            withCurrency
          />
        </FieldRow>
        <FieldRow>
          <FormField label={t('data.plans.start')}>
            {(f) => <Input {...f} type="date" value={v.start} onChange={(e) => draft.set('start', e.target.value)} />}
          </FormField>
          <FormField label={t('data.plans.interval')} error={v.every.trim() && !everyOk ? t('data.plans.intervalRange') : null}>
            {(f) => (
              <div className="flex gap-2">
                <Input {...f} inputMode="numeric" className="w-16 tabular-nums text-right" value={v.every} onChange={(e) => draft.set('every', e.target.value)} />
                <Select value={v.unit} onValueChange={(next) => draft.set('unit', next as 'months' | 'weeks')}>
                  <SelectTrigger aria-label={t('data.plans.unit')} className="flex-1 h-9 text-sm">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="months">{t('data.plans.months')}</SelectItem>
                    <SelectItem value="weeks">{t('data.plans.weeks')}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            )}
          </FormField>
        </FieldRow>
        <NumberField
          label={currency ? `${t('data.plans.amount')} (${currency})` : t('data.plans.amount')}
          value={v.amount}
          onChange={(next) => draft.set('amount', next)}
        />
        <FieldRow>
          <NumberField label={t('transactions.fees')} value={v.fees} onChange={(next) => draft.set('fees', next)} />
          <NumberField label={t('transactions.taxes')} value={v.taxes} onChange={(next) => draft.set('taxes', next)} />
        </FieldRow>
        <Switch checked={v.autoGenerate} onCheckedChange={(next) => draft.set('autoGenerate', next)} label={t('data.plans.autoGenerate')} />
        <NoteField label={t('sheet.note')} value={v.note} onChange={(next) => draft.set('note', next)} />
      </EditorPane>

      <ModalDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        size="sm"
        title={t('data.accounts.deleteTitle', { name: stored.name })}
        description={t('data.plans.deleteText')}
        footer={
          <>
            <DialogClose asChild>
              <Button variant="secondary">{t('data.cancel')}</Button>
            </DialogClose>
            <Button
              busy={mutation.isPending}
              onClick={() =>
                mutation.mutate([{ op: 'plan.delete', input: { name: target } }], {
                  onSuccess: () => {
                    draft.reset();
                    setConfirmDelete(false);
                    onClosed();
                  },
                  onError: () => setConfirmDelete(false),
                })
              }
              className="bg-negative text-white"
            >
              {t('data.delete')}
            </Button>
          </>
        }
      >
        {null}
      </ModalDialog>
    </>
  );
}
