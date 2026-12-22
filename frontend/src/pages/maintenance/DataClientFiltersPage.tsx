import { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import type { AccountsResponse, Change, ClientFilterState } from '@/api/types';
import { EditorPane, MaskLayout } from '@/components/maintenance/MaskLayout';
import { Page } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { FabSpacer, PrimaryAction } from '@/components/ui/Fab';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Notice } from '@/components/ui/Notice';
import { EmptyState, ListSkeleton, MutationError } from '@/components/ui/QueryState';
import { ReorderList } from '@/components/ui/ReorderList';
import { useDraft } from '@/hooks/useDraft';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useAccountsQuery, useClientFiltersQuery, useDataChangesMutation, useWriteLockReason } from '@/hooks/useQueries';
import { partitionAccounts } from '@/lib/accounts';
import { FROM_DESKTOP } from '@/lib/breakpoints';
import { cn } from '@/lib/cn';
import { groupElements, parseShare } from '@/lib/groupShares';
import { formatNumberInput } from '@/lib/numberInput';
import { dataClientFilterPath } from '@/lib/routes';

const NEW = 'new';

/**
 * PP's grouped accounts: their order on the left, the name, depots, accounts and shares of one on the right.
 * They are the entries `Grouped accounts` of the global filter, here and in PP.
 */
export function DataClientFiltersPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { target } = useParams<{ target: string }>();
  const filtersQuery = useClientFiltersQuery();
  const accountsQuery = useAccountsQuery();
  const writeLock = useWriteLockReason();
  const isSplit = useMediaQuery(FROM_DESKTOP);
  const open = (next?: string) => navigate(dataClientFilterPath(next), { replace: isSplit || Boolean(target) });

  const groups = filtersQuery.data?.filters;
  const accounts = accountsQuery.data;
  const error = filtersQuery.error ?? accountsQuery.error;

  return (
    <Page>
      {error ? (
        <MutationError mutation={{ isError: true, error }} />
      ) : groups && accounts ? (
        <MaskLayout
          header={
            <PageHeader
              variant="detail"
              backLabel={t('data.accounts.backToAccounts')}
              title={t('data.groups.title')}
              actionsLayout="inline"
              actionsHiddenOnMobile
              actions={
                <PrimaryAction label={t('data.groups.new')} onClick={() => open(NEW)} disabled={Boolean(writeLock)} title={writeLock} fab={!target} />
              }
            />
          }
          selected={Boolean(target)}
          emptyHint={t('data.groups.selectHint')}
          list={<GroupList groups={groups} selected={target} onSelect={open} />}
          editor={
            target && (
              <GroupEditor
                key={target}
                target={target}
                group={groups.find((g) => g.uuid === target)}
                accounts={accounts}
                onSaved={(uuid) => navigate(dataClientFilterPath(uuid), { replace: true })}
                onClosed={() => navigate(dataClientFilterPath(), { replace: true })}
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

function GroupList({ groups, selected, onSelect }: { groups: readonly ClientFilterState[]; selected?: string; onSelect: (uuid: string) => void }) {
  const { t } = useTranslation();
  const { locale } = usePortfolio();
  const writeLock = useWriteLockReason();
  const mutation = useDataChangesMutation();
  // The new order shows at once; a failed save puts the stored one back.
  const [moved, setMoved] = useState<string[] | null>(null);
  const byId = useMemo(() => new Map(groups.map((g) => [g.uuid, g])), [groups]);

  if (groups.length === 0) return <EmptyState title={t('data.groups.none')} description={t('data.groups.noneHint')} />;

  const nameOf = (uuid: string) => byId.get(uuid)?.name || t('data.groups.unnamed');
  const contents = (g: ClientFilterState) =>
    g.usable
      ? g.elements
          .map((e) => (e.sharePercent < 100 ? `${e.name} ${formatNumberInput(e.sharePercent, locale, 2)} %` : e.name))
          .join(', ')
      : t('data.groups.unusable');
  const reorder = (uuids: string[]) => {
    if (writeLock || mutation.isPending) return;
    setMoved(uuids);
    mutation.mutate([{ op: 'clientFilter.reorder', input: { uuids } }], { onSettled: () => setMoved(null) });
  };

  return (
    <div className="space-y-3 p-3.5 md:p-4">
      <p className="text-xs text-fg-muted">{t('data.groups.orderHint')}</p>
      <ReorderList
        ids={moved ?? groups.map((g) => g.uuid)}
        onReorder={reorder}
        label={t('data.groups.title')}
        itemLabel={nameOf}
        onSelect={onSelect}
        rowContent={(uuid) => {
          const group = byId.get(uuid);
          return (
            <span className="min-w-0 flex-1 py-1.5">
              <span className={cn('block truncate', uuid === selected && 'text-accent')}>{nameOf(uuid)}</span>
              {group && <span className="block truncate text-[11px] font-normal text-fg-muted">{contents(group)}</span>}
            </span>
          );
        }}
      />
      <MutationError mutation={mutation} />
    </div>
  );
}

interface GroupValues {
  name: string;
  /** Typed share per chosen depot or account; one that is missing is not in the group. */
  shares: Record<string, string>;
}

function GroupEditor({
  target,
  group,
  accounts,
  onSaved,
  onClosed,
}: {
  target: string;
  group?: ClientFilterState;
  accounts: AccountsResponse;
  onSaved: (uuid: string) => void;
  onClosed: () => void;
}) {
  const { t } = useTranslation();
  const { selectedFileId, locale, language } = usePortfolio();
  const mutation = useDataChangesMutation();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const isNew = !group && target === NEW;

  const sections = useMemo(() => {
    const ordered = <T extends { name: string; retired: boolean }>(items: readonly T[]) => {
      const { active, inactive } = partitionAccounts(items, locale);
      return [...active, ...inactive];
    };
    return [
      { id: 'depots', label: t('controls.scopeGroups.depots'), items: ordered(accounts.portfolios).map(({ uuid, name, retired }) => ({ uuid, name, retired })) },
      {
        id: 'accounts',
        label: t('controls.scopeGroups.accounts'),
        items: ordered(accounts.accounts).map(({ uuid, name, currency, retired }) => ({ uuid, name: `${name} (${currency})`, retired })),
      },
    ].filter((s) => s.items.length > 0);
  }, [accounts, locale, t]);

  const stored = useMemo<GroupValues>(
    () => ({
      name: group?.name ?? '',
      shares: Object.fromEntries((group?.elements ?? []).map((e) => [e.uuid, formatNumberInput(e.sharePercent, locale, 2)])),
    }),
    [group, locale],
  );
  const draft = useDraft<GroupValues>(`folio.draft.${selectedFileId}.group.${language}.${target}`, stored);
  const { name, shares } = draft.values;

  if (!isNew && !group) {
    return <MutationError mutation={{ isError: true, error: new Error(t('errors.client-filter-not-found')) }} />;
  }

  // Stored members keep their place, new ones follow: putting one back is no change.
  const setShare = (uuid: string, share: string | null) => {
    const next = { ...shares };
    if (share === null) delete next[uuid];
    else next[uuid] = share;
    const order = [...Object.keys(stored.shares), ...sections.flatMap((s) => s.items.map((i) => i.uuid))];
    draft.set('shares', Object.fromEntries([...new Set(order)].filter((id) => id in next).map((id) => [id, next[id]])));
  };

  const elements = groupElements(shares, locale);
  const suggested = sections
    .flatMap((s) => s.items)
    .filter((i) => i.uuid in shares)
    .map((i) => [...accounts.portfolios, ...accounts.accounts].find((a) => a.uuid === i.uuid)?.name)
    .join(', ');

  const save = () => {
    const change: Change = isNew
      ? { op: 'clientFilter.create', input: { name: name.trim(), elements } }
      : {
          op: 'clientFilter.update',
          input: {
            uuid: target,
            ...(draft.changed.name !== undefined && { name: name.trim() }),
            ...(draft.changed.shares !== undefined && { elements }),
          },
        };
    mutation.mutate([change], {
      onSuccess: (res) => {
        draft.reset();
        onSaved(res.results[0]?.uuid ?? target);
      },
    });
  };

  return (
    <>
      <EditorPane
        formId="group-editor"
        title={isNew ? t('data.groups.new') : stored.name || t('data.groups.unnamed')}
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
        canSave={elements !== null}
        blocked={Object.keys(shares).length === 0 ? t('data.groups.chooseOne') : undefined}
      >
        {Boolean(group?.unknownElements) && (
          <Notice tone="info">{t('data.groups.unknownElements', { count: group?.unknownElements })}</Notice>
        )}
        <FormField label={t('data.groups.name')} hint={name.trim() ? undefined : t('data.groups.nameHint')}>
          {(f) => (
            <Input
              {...f}
              maxLength={200}
              autoComplete="off"
              placeholder={suggested}
              value={name}
              onChange={(e) => draft.set('name', e.target.value)}
            />
          )}
        </FormField>
        <p className="text-xs text-fg-muted">{t('data.groups.shareHint')}</p>
        {sections.map((section) => (
          <div key={section.id} role="group" aria-label={section.label} className="space-y-1.5">
            <div aria-hidden="true" className="text-xs font-medium text-fg-muted">
              {section.label}
            </div>
            <ul className="overflow-hidden rounded-lg border border-border divide-y divide-border">
              {section.items.map((item) => (
                <ElementRow
                  key={item.uuid}
                  item={item}
                  share={shares[item.uuid] ?? null}
                  invalid={item.uuid in shares && parseShare(shares[item.uuid], locale) === null}
                  onToggle={(on) => setShare(item.uuid, on ? (stored.shares[item.uuid] ?? '100') : null)}
                  onShare={(share) => setShare(item.uuid, share)}
                />
              ))}
            </ul>
          </div>
        ))}
      </EditorPane>

      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={t('data.accounts.deleteTitle', { name: stored.name || t('data.groups.unnamed') })}
        description={t('data.groups.deleteText')}
        confirmLabel={t('data.delete')}
        cancelLabel={t('data.cancel')}
        tone="danger"
        busy={mutation.isPending}
        onConfirm={() =>
          mutation.mutate([{ op: 'clientFilter.delete', input: { uuid: target } }], {
            onSuccess: () => {
              draft.reset();
              setConfirmDelete(false);
              onClosed();
            },
            onError: () => setConfirmDelete(false),
          })
        }
      />
    </>
  );
}

/** One depot or account: a checkbox, and its share once it is in the group. */
function ElementRow({
  item,
  share,
  invalid,
  onToggle,
  onShare,
}: {
  item: { uuid: string; name: string; retired: boolean };
  share: string | null;
  invalid: boolean;
  onToggle: (on: boolean) => void;
  onShare: (share: string) => void;
}) {
  const { t } = useTranslation();
  const checked = share !== null;
  const errorId = `share-error-${item.uuid}`;
  return (
    <li className={cn('px-3', checked && 'bg-accent/8')}>
      <div className="flex min-h-12 items-center gap-3">
        <label className="flex min-h-12 min-w-0 flex-1 cursor-pointer items-center gap-3 py-1.5">
          {/* folio-allow no-raw-checkbox: members of a list, not a setting */}
          <input
            type="checkbox"
            checked={checked}
            onChange={(e) => onToggle(e.target.checked)}
            className="h-4 w-4 shrink-0 accent-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
          />
          <span className="min-w-0 text-sm text-fg break-words">
            {item.name}
            {item.retired && <span className="block text-xs text-fg-muted">{t('data.groups.inactive')}</span>}
          </span>
        </label>
        {checked && (
          <span className="flex shrink-0 items-center gap-1.5 text-sm text-fg-muted">
            <Input
              inputMode="decimal"
              autoComplete="off"
              aria-label={t('data.groups.shareOf', { name: item.name })}
              aria-invalid={invalid || undefined}
              aria-describedby={invalid ? errorId : undefined}
              value={share}
              onChange={(e) => onShare(e.target.value)}
              className="w-20 text-right tabular-nums"
            />
            <span aria-hidden="true">%</span>
          </span>
        )}
      </div>
      {invalid && (
        <p id={errorId} role="alert" className="pb-2 text-right text-xs text-negative">
          {t('data.groups.shareRange')}
        </p>
      )}
    </li>
  );
}
