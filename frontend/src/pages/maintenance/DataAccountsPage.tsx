import { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { AccountsResponse, Change } from '@/api/types';
import { AccountsList } from '@/components/domain/AccountsList';
import { EditorPane, FieldRow, MaskLayout } from '@/components/maintenance/MaskLayout';
import { Page } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/Button';
import { DialogClose, ModalDialog } from '@/components/ui/Dialog';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { ListSkeleton, MutationError, QueryState } from '@/components/ui/QueryState';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/Select';
import { Switch } from '@/components/ui/Switch';
import { useDraft } from '@/hooks/useDraft';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useAccountsQuery, useCanWrite, useDataChangesMutation } from '@/hooks/useQueries';
import { currencyOptions } from '@/lib/currencies';
import { dataAccountPath } from '@/lib/routes';

const NEW_ACCOUNT = 'new-account';
const NEW_DEPOT = 'new-depot';
const NO_REFERENCE = '__none';

/**
 * Data maintenance: cash accounts and depots. List on the left, editor on the right; `new-account` and
 * `new-depot` open an empty editor.
 */
export function DataAccountsPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { target } = useParams<{ target: string }>();
  const accountsQuery = useAccountsQuery();
  // Switching objects on wide screens replaces the entry, so Back leaves the mask instead of stepping through rows.
  const open = (next: string) => navigate(dataAccountPath(next), { replace: Boolean(target) });
  const canWrite = useCanWrite();

  return (
    <Page>
      <PageHeader
        title={t('data.accounts.title')}
        actionsLayout="inline"
        actions={
          canWrite && <div className="flex items-center gap-1.5">
            <Button variant="secondary" size="sm" onClick={() => open(NEW_ACCOUNT)}>
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              {t('data.accounts.newAccount')}
            </Button>
            <Button variant="secondary" size="sm" onClick={() => open(NEW_DEPOT)}>
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              {t('data.accounts.newDepot')}
            </Button>
          </div>
        }
        className={target ? 'hidden md:flex' : undefined}
      />
      <QueryState query={accountsQuery} loading={<ListSkeleton className="p-3.5" />}>
        {(data) => (
          <MaskLayout
            selected={Boolean(target)}
            emptyHint={t('data.accounts.selectHint')}
            list={<AccountsList data={data} showRetired selectedUuid={target} onSelect={open} />}
            editor={target && <AccountEditor key={target} target={target} data={data} onDone={(uuid) => navigate(dataAccountPath(uuid), { replace: true })} />}
          />
        )}
      </QueryState>
    </Page>
  );
}

interface AccountForm {
  name: string;
  currency: string;
  referenceAccountUuid: string;
  active: boolean;
}

function AccountEditor({
  target,
  data,
  onDone,
}: {
  target: string;
  data: AccountsResponse;
  onDone: (uuid?: string) => void;
}) {
  const { t } = useTranslation();
  const { selectedFile, selectedFileId } = usePortfolio();
  const mutation = useDataChangesMutation();
  const [confirmDelete, setConfirmDelete] = useState(false);

  const account = data.accounts.find((a) => a.uuid === target);
  const depot = data.portfolios.find((p) => p.uuid === target);
  const isNew = target === NEW_ACCOUNT || target === NEW_DEPOT;
  const kind: 'ACCOUNT' | 'PORTFOLIO' = target === NEW_ACCOUNT || account ? 'ACCOUNT' : 'PORTFOLIO';
  const baseCurrency = selectedFile?.baseCurrency ?? 'EUR';

  const stored = useMemo<AccountForm>(
    () => ({
      name: account?.name ?? depot?.name ?? '',
      currency: account?.currency ?? baseCurrency,
      referenceAccountUuid:
        depot?.referenceAccountUuid ??
        (isNew ? (data.accounts.find((a) => !a.retired)?.uuid ?? NO_REFERENCE) : NO_REFERENCE),
      active: !(account?.retired ?? depot?.retired ?? false),
    }),
    [account, depot, baseCurrency, isNew, data.accounts],
  );
  const draft = useDraft<AccountForm>(`folio.draft.${selectedFileId}.account.${target}`, stored);
  const v = draft.values;
  const currencies = useMemo(() => currencyOptions([baseCurrency, ...data.accounts.map((a) => a.currency)]), [baseCurrency, data.accounts]);
  const referenceChoices = data.accounts.filter((a) => !a.retired || a.uuid === v.referenceAccountUuid);

  if (!isNew && !account && !depot) {
    return <MutationError mutation={{ isError: true, error: new Error(t('data.accounts.notFound')) }} />;
  }

  const save = () => {
    const changes: Change[] = [];
    const ref = v.referenceAccountUuid === NO_REFERENCE ? undefined : v.referenceAccountUuid;
    if (isNew) {
      changes.push(
        kind === 'ACCOUNT'
          ? { op: 'account.create', input: { name: v.name.trim(), currency: v.currency } }
          : { op: 'depot.create', input: { name: v.name.trim(), referenceAccountUuid: ref } },
      );
    } else {
      const c = draft.changed;
      const input: Record<string, unknown> = { uuid: target };
      if (c.name !== undefined) input.name = v.name.trim();
      if (c.active !== undefined) input.retired = !v.active;
      if (kind === 'ACCOUNT' && c.currency !== undefined) input.currency = v.currency;
      if (kind === 'PORTFOLIO' && c.referenceAccountUuid !== undefined && ref) input.referenceAccountUuid = ref;
      changes.push({ op: kind === 'ACCOUNT' ? 'account.update' : 'depot.update', input });
    }
    mutation.mutate(changes, {
      onSuccess: (res) => {
        draft.reset();
        if (isNew) onDone(res.results[0]?.uuid ?? undefined);
      },
    });
  };

  const remove = () =>
    mutation.mutate([{ op: kind === 'ACCOUNT' ? 'account.delete' : 'depot.delete', input: { uuid: target } }], {
      onSuccess: () => {
        draft.reset();
        setConfirmDelete(false);
        onDone();
      },
      onError: () => setConfirmDelete(false),
    });

  const title = isNew
    ? kind === 'ACCOUNT'
      ? t('data.accounts.newAccount')
      : t('data.accounts.newDepot')
    : v.name || stored.name;

  return (
    <>
      <EditorPane
        formId="account-editor"
        title={title}
        subtitle={<p className="text-xs text-fg-muted mt-0.5">{kind === 'ACCOUNT' ? t('data.accounts.kindAccount') : t('data.accounts.kindDepot')}</p>}
        onSubmit={save}
        dirty={draft.dirty}
        isNew={isNew}
        saving={mutation.isPending}
        onDiscard={() => {
          draft.reset();
          mutation.reset();
          if (isNew) onDone();
        }}
        onDelete={() => setConfirmDelete(true)}
        mutation={mutation}
        canSave={v.name.trim().length > 0}
      >
        <FormField label={t('data.accounts.name')}>
          {(field) => (
            <Input
              {...field}
              autoFocus={isNew}
              value={v.name}
              maxLength={200}
              onChange={(e) => draft.set('name', e.target.value)}
            />
          )}
        </FormField>
        <FieldRow>
          {kind === 'ACCOUNT' ? (
            <FormField label={t('data.accounts.currency')}>
              {(field) => (
                <Select value={v.currency} onValueChange={(next) => draft.set('currency', next)}>
                  <SelectTrigger {...field} className="w-full h-9 text-sm">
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
          ) : (
            <FormField label={t('accounts.referenceAccount')}>
              {(field) => (
                <Select value={v.referenceAccountUuid} onValueChange={(next) => draft.set('referenceAccountUuid', next)}>
                  <SelectTrigger {...field} className="w-full h-9 text-sm">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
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
          )}
          {!isNew && (
            <div className="flex items-end pb-1.5">
              <Switch
                checked={v.active}
                onCheckedChange={(next) => draft.set('active', next)}
                label={t('data.accounts.active')}
              />
            </div>
          )}
        </FieldRow>
      </EditorPane>

      <ModalDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        size="sm"
        title={t('data.accounts.deleteTitle', { name: stored.name })}
        description={t('data.accounts.deleteText')}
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
