import { useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Copy } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { AccountsResponse, InstrumentsResponse, TransactionDraft, WriteWarning } from '@/api/types';
import { SecurityField } from '@/components/domain/SecurityPicker';
import { AmountsGate } from '@/components/maintenance/AmountsGate';
import { AccountSelect, EditorPane, FieldRow, NoteField, NumberField } from '@/components/maintenance/MaskLayout';
import { Page } from '@/components/layout/Page';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Notice } from '@/components/ui/Notice';
import { ListSkeleton, QueryState } from '@/components/ui/QueryState';
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/components/ui/Select';
import { useBack } from '@/hooks/useAppNavigation';
import { useDraft } from '@/hooks/useDraft';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import {
  useAccountsQuery,
  useDataChangesMutation,
  useInstrumentsQuery,
  useTransactionDraftQuery,
} from '@/hooks/useQueries';
import {
  BOOKING_GROUPS,
  EMPTY_BOOKING,
  type BookingType,
  type BookingValues,
  amountMayBeZero,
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
import { warningMessage } from '@/lib/errors';
import { formatDate } from '@/lib/format';
import { dataTransactionPath } from '@/lib/routes';

const NEW = 'new';

/**
 * Booking mask: the editor of one booking, opened from a ⋯ menu ("New booking") or a booking sheet
 * ("Edit"). `new` opens an empty editor (`?security=`, `?account=`, `?depot=`, `?type=` preselect,
 * `?from=<uuid>` duplicates a booking). Saving or deleting returns to where the mask was opened from.
 */
export function DataTransactionsPage() {
  const navigate = useNavigate();
  const back = useBack();
  const { target = NEW } = useParams<{ target: string }>();
  const [params] = useSearchParams();
  const [warnings, setWarnings] = useState<WriteWarning[]>([]);
  const accountsQuery = useAccountsQuery();
  const instrumentsQuery = useInstrumentsQuery();

  const accounts = accountsQuery.data;
  const instruments = instrumentsQuery.data;

  return (
    <Page>
      {accounts && instruments ? (
        <BookingEditor
          key={`${target}:${params.toString()}`}
          target={target}
          params={params}
          accounts={accounts}
          instruments={instruments}
          warnings={warnings}
          onSaved={(uuid, w) => {
            // Warnings stay readable on the saved booking; otherwise the mask is done.
            if (w.length === 0) return back();
            setWarnings(w);
            navigate(dataTransactionPath(uuid), { replace: true });
          }}
          onClosed={back}
          onDuplicate={(uuid) => {
            setWarnings([]);
            navigate(dataTransactionPath(NEW, { from: uuid }), { replace: true });
          }}
        />
      ) : (
        <ListSkeleton className="p-5" rows={6} />
      )}
    </Page>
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
  warnings: WriteWarning[];
  onSaved: (uuid: string, warnings: WriteWarning[]) => void;
  onClosed: () => void;
  onDuplicate: (uuid: string) => void;
}) {
  const { t } = useTranslation();
  const isNew = target === NEW;
  const source = isNew ? (params.get('from') ?? undefined) : target;
  // Once saved or deleted the stored booking is gone (an update re-books it under a new UUID): stop refetching it.
  const [finished, setFinished] = useState(false);
  const draftQuery = useTransactionDraftQuery(source, !finished);
  const form = (stored: TransactionDraft | null) => (
    <BookingForm
      target={target}
      stored={stored}
      params={params}
      accounts={accounts}
      instruments={instruments}
      warnings={warnings}
      onSaved={(uuid, w) => {
        setFinished(true);
        onSaved(uuid, w);
      }}
      onClosed={() => {
        setFinished(true);
        onClosed();
      }}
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
  warnings: WriteWarning[];
  onSaved: (uuid: string, warnings: WriteWarning[]) => void;
  onClosed: () => void;
  onDuplicate: (uuid: string) => void;
  title?: string;
}) {
  const { t } = useTranslation();
  const { locale, language, amountsHidden, selectedFileId, selectedFile } = usePortfolio();
  const mutation = useDataChangesMutation();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const isNew = target === NEW;

  const initial = useMemo<BookingValues>(() => {
    if (stored) return { ...fromDraft(stored, locale), ...(isNew ? { date: todayIso(), time: '', exDate: '' } : {}) };
    const known = <T extends { uuid: string }>(items: readonly T[], uuid: string | null) => (uuid && items.some((i) => i.uuid === uuid) ? uuid : '');
    const depot = known(accounts.portfolios, params.get('depot')) || (accounts.portfolios.find((p) => !p.retired)?.uuid ?? '');
    const reference = accounts.portfolios.find((p) => p.uuid === depot)?.referenceAccountUuid ?? '';
    const type = (params.get('type') as BookingType | null) ?? 'BUY';
    return {
      ...EMPTY_BOOKING,
      type: BOOKING_GROUPS.some((g) => g.types.includes(type)) ? type : 'BUY',
      date: todayIso(),
      securityUuid: known(instruments.instruments, params.get('security')),
      portfolioUuid: depot,
      accountUuid: known(accounts.accounts, params.get('account')) || reference,
    };
  }, [stored, isNew, locale, params, accounts.portfolios, accounts.accounts, instruments.instruments]);

  // Numbers are kept as typed, so the key carries the UI language: another language starts from the stored values.
  const draft = useDraft<BookingValues>(`folio.draft.${selectedFileId}.tx.${language}.${target}${isNew ? `.${params.toString()}` : ''}`, initial);
  const v = draft.values;
  const f = fieldsOf(v.type);

  const accountsByUuid = useMemo(() => new Map(accounts.accounts.map((a) => [a.uuid, a])), [accounts.accounts]);
  const security = instruments.instruments.find((i) => i.uuid === v.securityUuid);
  const bookingAccount = accountsByUuid.get(f.fromToAccount ? v.fromAccountUuid : v.accountUuid);
  // Same rule as the server: the cash account's currency, else the depot's reference account's, else the file's.
  const depotReference = accountsByUuid.get(accounts.portfolios.find((p) => p.uuid === v.portfolioUuid)?.referenceAccountUuid ?? '');
  const bookingCurrency =
    (f.account || f.fromToAccount ? bookingAccount?.currency : depotReference?.currency) ?? selectedFile?.baseCurrency ?? stored?.currency ?? '';
  const currenciesDiffer =
    (f.security && !f.toDepot && Boolean(security?.currency) && Boolean(bookingCurrency) && security?.currency !== bookingCurrency) ||
    (f.fromToAccount && accountsByUuid.get(v.toAccountUuid)?.currency !== undefined && accountsByUuid.get(v.toAccountUuid)?.currency !== bookingAccount?.currency);
  const needsFx = currenciesDiffer || Boolean(parseNumber(v.fxRate, locale));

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
    const previous = accounts.portfolios.find((p) => p.uuid === v.portfolioUuid)?.referenceAccountUuid;
    // Like PP: the cash account follows the depot's reference account unless the user picked another one.
    if (reference && f.account && (!v.accountUuid || v.accountUuid === previous)) draft.set('accountUuid', reference);
  };

  // Different currencies need a rate: without one the total would be computed at 1 (#518).
  const missing = missingField(v, locale) ?? (currenciesDiffer && !((parseNumber(v.fxRate, locale) ?? 0) > 0) ? 'fxRate' : null);
  const save = () =>
    draft.save(mutation, toChanges(v, locale, isNew ? undefined : { uuid: target, values: initial }), {
      onSuccess: (res) => {
        // An update re-books the transaction under a new UUID (result.uuid); a create names it in results[].uuid.
        const first = res.results[0];
        const uuid = isNew ? first?.uuid : ((first?.result as { uuid?: string } | null)?.uuid ?? first?.uuid);
        if (uuid) onSaved(uuid, res.warnings);
      },
    });
  const remove = () =>
    draft.save(mutation, [{ op: 'transaction.delete', input: { uuid: target } }], {
      onSuccess: () => {
        setConfirmDelete(false);
        onClosed();
      },
      onError: () => setConfirmDelete(false),
    });

  const typeChoices = isNew ? BOOKING_GROUPS : [groupOf(v.type)];
  const typeFixed = typeChoices.every((g) => g.types.length === 1);
  const activeOrSelected = <T extends { uuid: string; retired: boolean }>(items: readonly T[], selected: string) =>
    items.filter((i) => !i.retired || i.uuid === selected);
  const heading = title ?? `${t(`transactions.types.${v.type}`)} · ${security?.name ?? bookingAccount?.name ?? ''}`;
  if (stored && amountsHidden) return <AmountsGate variant="detail" title={heading} />;

  const labels: Partial<Record<keyof BookingValues, string>> = {
    date: t('transactions.date'),
    securityUuid: t('transactions.security'),
    portfolioUuid: f.toDepot ? t('data.transactions.fromDepot') : t('transactions.portfolio'),
    toPortfolioUuid: t('data.transactions.toDepot'),
    accountUuid: f.depot ? t('data.transactions.counterAccount') : t('transactions.cashAccount'),
    fromAccountUuid: t('data.transactions.fromAccount'),
    toAccountUuid: t('data.transactions.toAccount'),
    shares: t('transactions.shares'),
    price: t('sheet.price'),
    fees: t('transactions.fees'),
    taxes: t('transactions.taxes'),
    fxRate: t('data.transactions.fxRateShort'),
    amount: t(f.price ? 'data.transactions.total' : 'transactions.amount'),
  };
  const amountLabel = `${labels.amount}${bookingCurrency ? ` (${bookingCurrency})` : ''}`;

  return (
    <>
      <EditorPane
        formId="booking-editor"
        variant="detail"
        title={heading}
        subtitle={
          !isNew && (
            <p className="text-xs text-fg-muted mt-0.5 tabular-nums">{formatDate(stored!.date, locale)}</p>
          )
        }
        onSubmit={save}
        // Every edit books anew under another id, so an outdated mask finds no booking to overwrite.
        draft={null}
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
        blocked={missing ? t(v[missing].trim() ? 'data.check' : 'data.missing', { field: labels[missing] }) : undefined}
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
              <p key={`${w.code}:${w.message}`}>{warningMessage(w)}</p>
            ))}
          </Notice>
        )}
        <FieldRow>
          <FormField label={t('transactions.type')} hint={typeFixed ? t('data.transactions.typeFixed') : undefined}>
            {(field) => (
              <Select value={v.type} onValueChange={(next) => setField('type', next as BookingType)} disabled={typeFixed}>
                <SelectTrigger {...field} className="w-full">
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
              {(field) => <Input {...field} type="time" step={v.time.length > 5 ? 1 : 60} value={v.time} onChange={(e) => setField('time', e.target.value)} />}
            </FormField>
          </div>
        </FieldRow>

        {f.exDate && (
          <FormField label={t('transactions.exDate')}>
            {(field) => <Input {...field} type="date" value={v.exDate} onChange={(e) => setField('exDate', e.target.value)} />}
          </FormField>
        )}

        {f.security && (
          <SecurityField value={v.securityUuid} onChange={(next) => setField('securityUuid', next)} />
        )}

        {(f.depot || f.account || f.fromToAccount) && (
          <FieldRow>
            {f.depot && (
              <AccountSelect
                label={labels.portfolioUuid!}
                value={v.portfolioUuid}
                onChange={setDepot}
                options={activeOrSelected(accounts.portfolios, v.portfolioUuid)}
              />
            )}
            {f.toDepot && (
              <AccountSelect
                label={labels.toPortfolioUuid!}
                value={v.toPortfolioUuid}
                onChange={(next) => setField('toPortfolioUuid', next)}
                options={activeOrSelected(accounts.portfolios, v.toPortfolioUuid).filter((p) => p.uuid !== v.portfolioUuid)}
              />
            )}
            {f.account && (
              <AccountSelect
                label={labels.accountUuid!}
                value={v.accountUuid}
                onChange={(next) => setField('accountUuid', next)}
                options={activeOrSelected(accounts.accounts, v.accountUuid)}
                withCurrency
              />
            )}
            {f.fromToAccount && (
              <>
                <AccountSelect
                  label={labels.fromAccountUuid!}
                  value={v.fromAccountUuid}
                  onChange={(next) => setField('fromAccountUuid', next)}
                  options={activeOrSelected(accounts.accounts, v.fromAccountUuid)}
                  withCurrency
                />
                <AccountSelect
                  label={labels.toAccountUuid!}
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
              <NumberField label={t('transactions.shares')} value={v.shares} onChange={(next) => setField('shares', next)} positive={v.type !== 'DIVIDENDS'} />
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
            positive={currenciesDiffer}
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
          positive={!amountMayBeZero(v.type)}
          className="font-semibold"
        />

        <NoteField label={t('sheet.note')} value={v.note} onChange={(next) => setField('note', next)} />
      </EditorPane>

      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={t('data.transactions.deleteTitle')}
        description={f.depot && f.account ? t('data.transactions.deleteTextPair') : undefined}
        confirmLabel={t('data.delete')}
        cancelLabel={t('data.cancel')}
        tone="danger"
        busy={mutation.isPending}
        onConfirm={remove}
      />
    </>
  );
}

