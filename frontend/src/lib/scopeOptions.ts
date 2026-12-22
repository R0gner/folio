import type { AccountsResponse, ClientFiltersResponse } from '@/api/types';

export interface ScopeOption {
  /** Request value: one id, or several joined by commas. */
  value: string;
  label: string;
}

export interface ScopeGroup {
  id: 'depots' | 'grouped' | 'accounts';
  options: ScopeOption[];
}

/**
 * What the global filter offers, like PP: each active depot alone and with its reference account, then the file's
 * grouped accounts; Folio adds the single accounts. A group whose depots and accounts are all gone stays out.
 */
export function scopeGroups(
  { portfolios, accounts }: Pick<AccountsResponse, 'portfolios' | 'accounts'>,
  { filters }: Pick<ClientFiltersResponse, 'filters'>,
): ScopeGroup[] {
  const groups: ScopeGroup[] = [
    {
      id: 'depots',
      options: portfolios
        .filter((p) => !p.retired)
        .flatMap((p) => {
          const depot = { value: p.uuid, label: p.name };
          const cash = accounts.find((a) => a.uuid === p.referenceAccountUuid);
          return cash ? [depot, { value: `${p.uuid},${cash.uuid}`, label: `${p.name} + ${cash.name}` }] : [depot];
        }),
    },
    { id: 'grouped', options: filters.filter((f) => f.usable).map((f) => ({ value: f.uuid, label: f.name })) },
    {
      id: 'accounts',
      options: accounts.filter((a) => !a.retired).map((a) => ({ value: a.uuid, label: `${a.name} (${a.currency})` })),
    },
  ];
  return groups.filter((g) => g.options.length > 0);
}

/**
 * The name of a filter's depots, accounts and groups; null when one of them is not in the file. Also for what the
 * list does not offer: a retired depot, or a combination an API client stored in a dashboard.
 */
export function scopeName(
  value: string,
  { portfolios, accounts }: Pick<AccountsResponse, 'portfolios' | 'accounts'>,
  { filters }: Pick<ClientFiltersResponse, 'filters'>,
): string | null {
  const known = [...portfolios, ...accounts, ...filters.filter((f) => f.usable)];
  const names = value.split(',').map((id) => known.find((o) => o.uuid === id)?.name);
  return names.every((n) => n !== undefined) ? names.join(' + ') : null;
}

/** Whether a filter counts a depot or account with less than 100 %; single ids always count in full. */
export function hasPartialShare(value: string, { filters }: Pick<ClientFiltersResponse, 'filters'>): boolean {
  const ids = value.split(',');
  return filters.some(
    (f) => ids.includes(f.uuid) && f.elements.some((e) => e.sharePercent < 100 && !ids.includes(e.uuid)),
  );
}
