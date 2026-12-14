import { useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Copy, Plus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { AccountsResponse, InstrumentsResponse, TransactionDraft, TransactionItem, TransactionsResponse } from '@/api/types';
import { EditorPane, FieldRow, MaskLayout } from '@/components/maintenance/MaskLayout';
import { Page } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/Button';
import type { DataTableColumn } from '@/components/ui/DataTable';
import { DialogClose, ModalDialog } from '@/components/ui/Dialog';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { ListHeader } from '@/components/ui/ListHeader';
import { Notice } from '@/components/ui/Notice';
import { PagedList } from '@/components/ui/PagedList';
import { ListSkeleton, QueryState } from '@/components/ui/QueryState';
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/components/ui/Select';
import { TransactionBadge } from '@/components/ui/TransactionBadge';
import { useDraft } from '@/hooks/useDraft';
import { usePagedRows } from '@/hooks/usePagedRows';
import { isString, usePersistentState } from '@/hooks/usePersistentState';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import {
  useAccountsQuery,
  useDataChangesMutation,
  useInfiniteTransactionsQuery,
  useInstrumentsQuery,
  useTransactionDraftQuery,
} from '@/hooks/useQueries';
import {
  BOOKING_GROUPS,
  EMPTY_BOOKING,
  type BookingType,
  type BookingValues,
  computeAmount,
  computePrice,
  fieldsOf,
  formatNumberInput,
  fromDraft,
  groupOf,
  missingField,
  parseNumber,
  toChanges,
} from '@/lib/bookingForm';
import { cn } from '@/lib/cn';
import { formatCurrency, formatDate } from '@/lib/format';
import { dataTransactionPath } from '@/lib/routes';

const NEW = 'new';
const selectTransactions = (page: TransactionsResponse) => page.transactions;

/**
 * Data maintenance: bookings. Searchable list on the left, the booking editor on the right; `new` opens an
 * empty editor (`?security=`, `?account=`, `?depot=` preselect, `?from=<uuid>` duplicates a booking).
 */
export function DataTransactionsPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { target } = useParams<{ target: string }>();
  const [params] = useSearchParams();
  const [warnings, setWarnings] = useState<string[]>([]);
  const accountsQuery = useAccountsQuery();
  const instrumentsQuery = useInstrumentsQuery();
  const open = (next: string, query?: Record<string, string>) => {
    setWarnings([]);
    navigate(dataTransactionPath(next, query), { replace: Boolean(target) });
  };

  const accounts = accountsQuery.data;
  const instruments = instrumentsQuery.data;

  return (
    <Page>
      <PageHeader
        title={t('data.transactions.title')}
        actionsLayout="inline"
        actions={
          <Button variant="secondary" size="sm" onClick={() => open(NEW)}>
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            {t('data.transactions.new')}
          </Button>
        }
        className={target ? 'hidden md:flex' : undefined}
      />
      <MaskLayout
        selected={Boolean(target)}
        emptyHint={t('data.transactions.selectHint')}
        list={<BookingList selectedUuid={target} onSelect={(uuid) => open(uuid)} />}
        editor={
          target &&
          (accounts && instruments ? (
            <BookingEditor
              key={`${target}:${params.toString()}`}
              target={target}
              params={params}
              accounts={accounts}
              instruments={instruments}
              warnings={warnings}
              onSaved={(uuid, w) => {
                setWarnings(w);
                navigate(dataTransactionPath(uuid), { replace: true });
              }}
              onClosed={() => navigate(dataTransactionPath(), { replace: true })}
              onDuplicate={(uuid) => open(NEW, { from: uuid })}
            />
          ) : (
            <ListSkeleton className="p-5" rows={6} />
          ))
        }
      />
    </Page>
  );
}

function BookingList({ selectedUuid, onSelect }: { selectedUuid?: string; onSelect: (uuid: string) => void }) {
  const { t } = useTranslation();
  const { locale, currency } = usePortfolio();
  const [search, setSearch] = usePersistentState('folio.data.transactions.search', '', { isValid: isString });
  const txQuery = useInfiniteTransactionsQuery({ search: search.trim() || undefined, sortBy: 'date', sortDir: 'desc', pageSize: 50 });
  const { rows, firstPage, pagination } = usePagedRows(txQuery, selectTransactions);
  const activeCurrency = firstPage?.currency ?? currency;

  const name = (tx: TransactionItem) =>
    tx.securityName ?? tx.counterpartyName ?? tx.accountName ?? t(`transactions.types.${tx.type}`, { defaultValue: tx.type });
  const columns = useMemo<DataTableColumn<TransactionItem>[]>(
    () => [
      {
        id: 'booking',
        header: t('data.transactions.booking'),
        fill: true,
        cell: (tx) => (
          <>
            <div className="flex items-center gap-1.5">
              <TransactionBadge type={tx.type} compact />
              <span className="text-[11px] text-fg-muted tabular-nums">{formatDate(tx.date, locale)}</span>
            </div>
            <div className="mt-0.5 text-sm font-medium text-fg truncate">{name(tx)}</div>
          </>
        ),
      },
      {
        id: 'amount',
        header: t('transactions.amount'),
        align: 'right',
        cellClassName: 'tabular-nums font-medium text-fg whitespace-nowrap',
        cell: (tx) => formatCurrency(tx.amountInReportingCurrency, activeCurrency, locale),
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps -- name() only reads t
    [t, locale, activeCurrency],
  );

  return (
    <>
      <ListHeader
        summary={null}
        search={{ value: search, onChange: setSearch, placeholder: t('transactions.searchPlaceholder') }}
      />
      <QueryState query={txQuery} loading={<ListSkeleton rows={6} className="p-3.5 md:p-0" />}>
        {() => (
          <PagedList
            rows={rows}
            columns={columns}
            getRowKey={(tx) => tx.uuid}
            rowType="object"
            onRowClick={(tx) => onSelect(tx.uuid)}
            getRowAriaLabel={(tx) => `${name(tx)} ${formatDate(tx.date, locale)}`}
            getRowClassName={(tx) => (tx.uuid === selectedUuid || tx.crossTransactionUuid === selectedUuid ? 'bg-accent/10' : undefined)}
            pagination={pagination}
            emptyTitle={t(search.trim() ? 'transactions.empty' : 'transactions.none')}
          />
        )}
      </QueryState>
    </>
  );
}

const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

function BookingEditor({
  target,
  params,
  accounts,
  instruments,
  warnings,
  onSaved,
  onClosed,
  onDuplicate,
}: {
  target: string;
  params: URLSearchParams;
  accounts: AccountsResponse;
  instruments: InstrumentsResponse;
  warnings: string[];
  onSaved: (uuid: string, warnings: string[]) => void;
  onClosed: () => void;
  onDuplicate: (uuid: string) => void;
}) {
  const { t } = useTranslation();
  const isNew = target === NEW;
  const source = isNew ? (params.get('from') ?? undefined) : target;
  const draftQuery = useTransactionDraftQuery(source);
  const form = (stored: TransactionDraft | null) => (
    <BookingForm
      target={target}
      stored={stored}
      params={params}
      accounts={accounts}
      instruments={instruments}
      warnings={warnings}
      onSaved={onSaved}
      onClosed={onClosed}
      onDuplicate={onDuplicate}
      title={isNew ? t('data.transactions.new') : undefined}
    />
  );
  if (!source) return form(null);
  return (
    <QueryState query={draftQuery} loading={<ListSkeleton className="p-5" rows={6} />}>
      {(stored) => form(stored)}
    </QueryState>
  );
}

function BookingForm({
  target,
  stored,
  params,
  accounts,
  instruments,
  warnings,
  onSaved,
  onClosed,
  onDuplicate,
  title,
}: {
  target: string;
  stored: TransactionDraft | null;
  params: URLSearchParams;
  accounts: AccountsResponse;
  instruments: InstrumentsResponse;
  warnings: string[];
  onSaved: (uuid: string, warnings: string[]) => void;
  onClosed: () => void;
  onDuplicate: (uuid: string) => void;
  title?: string;
}) {
  const { t } = useTranslation();
  const { locale, selectedFileId } = usePortfolio();
  const mutation = useDataChangesMutation();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const isNew = target === NEW;

  const initial = useMemo<BookingValues>(() => {
    if (stored) return { ...fromDraft(stored, locale), ...(isNew ? { date: todayIso(), time: '' } : {}) };
    const depot = params.get('depot') ?? '';
    const reference = accounts.portfolios.find((p) => p.uuid === depot)?.referenceAccountUuid ?? '';
    const type = (params.get('type') as BookingType | null) ?? 'BUY';
    return {
      ...EMPTY_BOOKING,
      type: BOOKING_GROUPS.some((g) => g.types.includes(type)) ? type : 'BUY',
      date: todayIso(),
      securityUuid: params.get('security') ?? '',
      portfolioUuid: depot || (accounts.portfolios.find((p) => !p.retired)?.uuid ?? ''),
      accountUuid: params.get('account') ?? reference,
    };
  }, [stored, isNew, locale, params, accounts.portfolios]);

  const draft = useDraft<BookingValues>(`folio.draft.${selectedFileId}.tx.${target}${isNew ? `.${params.toString()}` : ''}`, initial);
  const v = draft.values;
  const f = fieldsOf(v.type);

  const accountsByUuid = useMemo(() => new Map(accounts.accounts.map((a) => [a.uuid, a])), [accounts.accounts]);
  const security = instruments.instruments.find((i) => i.uuid === v.securityUuid);
  const bookingAccount = accountsByUuid.get(f.fromToAccount ? v.fromAccountUuid : v.accountUuid);
  const bookingCurrency = bookingAccount?.currency ?? stored?.currency ?? security?.currency ?? '';
  const needsFx =
    (f.security && f.account && Boolean(security?.currency) && Boolean(bookingAccount) && security?.currency !== bookingAccount?.currency) ||
    (f.fromToAccount && accountsByUuid.get(v.toAccountUuid)?.currency !== undefined && accountsByUuid.get(v.toAccountUuid)?.currency !== bookingAccount?.currency) ||
    Boolean(parseNumber(v.fxRate, locale));

  /** Sets a field; trade inputs keep total and price in step like PP. */
  const setField = <K extends keyof BookingValues>(field: K, value: BookingValues[K]) => {
    draft.set(field, value);
    const next = { ...v, [field]: value };
    if (!fieldsOf(next.type).price) return;
    if (field === 'amount') {
      const price = computePrice(next, locale);
      if (price !== null) draft.set('price', formatNumberInput(price, locale));
    } else if (['shares', 'price', 'fees', 'taxes', 'fxRate', 'type'].includes(field)) {
      const amount = computeAmount(next, locale);
      if (amount !== null) draft.set('amount', formatNumberInput(amount, locale, 2));
    }
  };

  const setDepot = (uuid: string) => {
    setField('portfolioUuid', uuid);
    const reference = accounts.portfolios.find((p) => p.uuid === uuid)?.referenceAccountUuid;
    if (reference && f.account && !v.accountUuid) draft.set('accountUuid', reference);
  };

  const missing = missingField(v, locale);
  const save = () =>
    mutation.mutate(toChanges(v, locale, isNew ? undefined : target), {
      onSuccess: (res) => {
        draft.reset();
        // An update re-books the transaction under a new UUID (result.uuid); a create names it in results[].uuid.
        const first = res.results[0];
        const uuid = isNew ? first?.uuid : ((first?.result as { uuid?: string } | null)?.uuid ?? first?.uuid);
        if (uuid) onSaved(uuid, res.warnings);
      },
    });
  const remove = () =>
    mutation.mutate([{ op: 'transaction.delete', input: { uuid: target } }], {
      onSuccess: () => {
        draft.reset();
        setConfirmDelete(false);
        onClosed();
      },
      onError: () => setConfirmDelete(false),
    });

  const typeChoices = isNew ? BOOKING_GROUPS : [groupOf(v.type)];
  const activeOrSelected = <T extends { uuid: string; retired: boolean }>(items: readonly T[], selected: string) =>
    items.filter((i) => !i.retired || i.uuid === selected);
  const securities = useMemo(
    () => [...instruments.instruments].sort((a, b) => a.name.localeCompare(b.name, locale)),
    [instruments.instruments, locale],
  );
  const amountLabel = `${t(f.price ? 'data.transactions.total' : 'transactions.amount')}${bookingCurrency ? ` (${bookingCurrency})` : ''}`;

  return (
    <>
      <EditorPane
        formId="booking-editor"
        title={title ?? `${t(`transactions.types.${v.type}`)} · ${security?.name ?? bookingAccount?.name ?? ''}`}
        subtitle={
          !isNew && (
            <p className="text-xs text-fg-muted mt-0.5 tabular-nums">{formatDate(stored!.date, locale)}</p>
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
        canSave={missing === null}
        extraActions={
          !isNew && (
            <Button type="button" variant="ghost" onClick={() => onDuplicate(target)} disabled={draft.dirty}>
              <Copy className="h-4 w-4" aria-hidden="true" />
              {t('data.transactions.duplicate')}
            </Button>
          )
        }
      >
        {warnings.length > 0 && !draft.dirty && (
          <Notice tone="warning">
            {warnings.map((w) => (
              <p key={w}>{w}</p>
            ))}
          </Notice>
        )}
        <FieldRow>
          <FormField label={t('transactions.type')}>
            {(field) => (
              <Select value={v.type} onValueChange={(next) => setField('type', next as BookingType)} disabled={typeChoices.every((g) => g.types.length === 1)}>
                <SelectTrigger {...field} className="w-full h-9 text-sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {typeChoices.map((g) => (
                    <SelectGroup key={g.id}>
                      {isNew && <SelectLabel>{t(`data.transactions.groups.${g.id}`)}</SelectLabel>}
                      {g.types.map((type) => (
                        <SelectItem key={type} value={type}>
                          {t(`transactions.types.${type}`)}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  ))}
                </SelectContent>
              </Select>
            )}
          </FormField>
          <div className="grid grid-cols-[1fr_7rem] gap-2">
            <FormField label={t('transactions.date')}>
              {(field) => <Input {...field} type="date" value={v.date} onChange={(e) => setField('date', e.target.value)} />}
            </FormField>
            <FormField label={t('data.transactions.time')}>
              {(field) => <Input {...field} type="time" value={v.time} onChange={(e) => setField('time', e.target.value)} />}
            </FormField>
          </div>
        </FieldRow>

        {f.security && (
          <FormField label={t('transactions.security')}>
            {(field) => (
              <Select value={v.securityUuid} onValueChange={(next) => setField('securityUuid', next)}>
                <SelectTrigger {...field} className="w-full h-9 text-sm">
                  <SelectValue placeholder={t('data.transactions.choose')} />
                </SelectTrigger>
                <SelectContent>
                  {activeOrSelected(securities, v.securityUuid).map((s) => (
                    <SelectItem key={s.uuid} value={s.uuid}>
                      {s.name}
                      {s.currency ? ` · ${s.currency}` : ''}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </FormField>
        )}

        {(f.depot || f.account || f.fromToAccount) && (
          <FieldRow>
            {f.depot && (
              <AccountSelect
                label={f.toDepot ? t('data.transactions.fromDepot') : t('transactions.portfolio')}
                value={v.portfolioUuid}
                onChange={setDepot}
                options={activeOrSelected(accounts.portfolios, v.portfolioUuid)}
              />
            )}
            {f.toDepot && (
              <AccountSelect
                label={t('data.transactions.toDepot')}
                value={v.toPortfolioUuid}
                onChange={(next) => setField('toPortfolioUuid', next)}
                options={activeOrSelected(accounts.portfolios, v.toPortfolioUuid).filter((p) => p.uuid !== v.portfolioUuid)}
              />
            )}
            {f.account && (
              <AccountSelect
                label={f.depot ? t('data.transactions.counterAccount') : t('transactions.cashAccount')}
                value={v.accountUuid}
                onChange={(next) => setField('accountUuid', next)}
                options={activeOrSelected(accounts.accounts, v.accountUuid)}
                withCurrency
              />
            )}
            {f.fromToAccount && (
              <>
                <AccountSelect
                  label={t('data.transactions.fromAccount')}
                  value={v.fromAccountUuid}
                  onChange={(next) => setField('fromAccountUuid', next)}
                  options={activeOrSelected(accounts.accounts, v.fromAccountUuid)}
                  withCurrency
                />
                <AccountSelect
                  label={t('data.transactions.toAccount')}
                  value={v.toAccountUuid}
                  onChange={(next) => setField('toAccountUuid', next)}
                  options={activeOrSelected(accounts.accounts, v.toAccountUuid).filter((a) => a.uuid !== v.fromAccountUuid)}
                  withCurrency
                />
              </>
            )}
          </FieldRow>
        )}

        {(f.shares || f.price) && (
          <FieldRow>
            {f.shares && (
              <NumberField label={t('transactions.shares')} value={v.shares} onChange={(next) => setField('shares', next)} />
            )}
            {f.price && (
              <NumberField
                label={`${t('sheet.price')}${security?.currency ? ` (${security.currency})` : ''}`}
                value={v.price}
                onChange={(next) => setField('price', next)}
              />
            )}
          </FieldRow>
        )}

        {needsFx && (
          <NumberField
            label={
              f.fromToAccount
                ? t('data.transactions.fxRateTransfer', {
                    from: bookingCurrency,
                    to: accountsByUuid.get(v.toAccountUuid)?.currency ?? '',
                  })
                : t('data.transactions.fxRate', { from: security?.currency ?? '', to: bookingCurrency })
            }
            value={v.fxRate}
            onChange={(next) => setField('fxRate', next)}
          />
        )}

        {(f.fees || f.taxes) && (
          <FieldRow>
            {f.fees && <NumberField label={t('transactions.fees')} value={v.fees} onChange={(next) => setField('fees', next)} />}
            {f.taxes && <NumberField label={t('transactions.taxes')} value={v.taxes} onChange={(next) => setField('taxes', next)} />}
          </FieldRow>
        )}

        <NumberField
          label={amountLabel}
          value={v.amount}
          onChange={(next) => setField('amount', next)}
          className="font-semibold"
        />

        <FormField label={t('sheet.note')}>
          {(field) => (
            <textarea
              {...field}
              rows={2}
              value={v.note}
              onChange={(e) => setField('note', e.target.value)}
              className="flex w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-fg placeholder:text-fg-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 focus-visible:border-accent"
            />
          )}
        </FormField>
      </EditorPane>

      <ModalDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        size="sm"
        title={t('data.transactions.deleteTitle')}
        description={f.depot && f.account ? t('data.transactions.deleteTextPair') : undefined}
        footer={
          <>
            <DialogClose asChild>
              <Button variant="secondary">{t('data.cancel')}</Button>
            </DialogClose>
            <Button busy={mutation.isPending} onClick={remove} className="bg-negative text-white">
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

function AccountSelect({
  label,
  value,
  onChange,
  options,
  withCurrency = false,
}: {
  label: string;
  value: string;
  onChange: (uuid: string) => void;
  options: readonly { uuid: string; name: string; currency?: string }[];
  withCurrency?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <FormField label={label}>
      {(field) => (
        <Select value={value} onValueChange={onChange}>
          <SelectTrigger {...field} className="w-full h-9 text-sm">
            <SelectValue placeholder={t('data.transactions.choose')} />
          </SelectTrigger>
          <SelectContent>
            {options.map((o) => (
              <SelectItem key={o.uuid} value={o.uuid}>
                {o.name}
                {withCurrency && o.currency ? ` · ${o.currency}` : ''}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
    </FormField>
  );
}

function NumberField({
  label,
  value,
  onChange,
  className,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  className?: string;
}) {
  const { t } = useTranslation();
  const { locale } = usePortfolio();
  const invalid = value.trim() !== '' && parseNumber(value, locale) === null;
  return (
    <FormField label={label} error={invalid ? t('data.transactions.notANumber') : null}>
      {(field) => (
        <Input
          {...field}
          inputMode="decimal"
          autoComplete="off"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className={cn('tabular-nums text-right', className)}
        />
      )}
    </FormField>
  );
}
