import { useEffect, useMemo } from 'react';
import { ApiError } from '@/api/client';
import { useTranslation } from 'react-i18next';
import { useCategoryOptions } from '@/hooks/useCategoryOptions';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useAccountsQuery, useClientFiltersQuery } from '@/hooks/useQueries';
import { scopeGroups, scopeName } from '@/lib/scopeOptions';

const COMMON_CURRENCIES = ['EUR', 'USD', 'CHF', 'GBP', 'JPY', 'CAD', 'AUD'];

/** Choices of the global filter's scope (depots, grouped accounts, accounts) and of the reporting currency. */
export function useScopeOptions() {
  const { selectedFile } = usePortfolio();
  const { data: accountsData } = useAccountsQuery();
  const { data: filtersData } = useClientFiltersQuery();
  return useMemo(() => {
    const set = new Set<string>(COMMON_CURRENCIES);
    if (selectedFile?.baseCurrency) set.add(selectedFile.baseCurrency);
    for (const acc of accountsData?.accounts ?? []) if (acc.currency) set.add(acc.currency);
    const file = accountsData ?? { portfolios: [], accounts: [] };
    const saved = filtersData ?? { filters: [] };
    return {
      currencies: Array.from(set),
      groups: scopeGroups(file, saved),
      /** Name of any filter scope, also one the groups do not offer; null when a part is not in the file. */
      nameOf: (scope: string) => scopeName(scope, file, saved),
      loaded: Boolean(accountsData && filtersData),
    };
  }, [selectedFile, accountsData, filtersData]);
}

/** What the applied filter leaves of the portfolio, by name; null without a filter. */
export function useFilterName(): string | null {
  const { t } = useTranslation();
  const { filter, depotFilter } = usePortfolio();
  const { nameOf } = useScopeOptions();
  const { applied, label } = useCategoryOptions();
  if (filter === 'all') return null;
  const parts = [depotFilter === 'all' ? null : nameOf(depotFilter), applied.length > 0 ? label : null].filter(Boolean);
  return parts.join(' · ') || t('share.partOfPortfolio');
}

/**
 * Falls back to "All" when the depot/account filter points at a depot, account or group the file no longer offers
 * (retired or deleted), as a reload does; otherwise the scope stays applied with a blank label.
 * Likewise the reporting currency falls back to the file's base currency when it is not offered
 * (any more) or the server does not know it.
 */
export function useStaleScopeReset() {
  const { depotFilter, setDepotFilter, currency, setCurrency, selectedFile } = usePortfolio();
  const { groups, currencies, loaded } = useScopeOptions();
  const { error: accountsError } = useAccountsQuery();
  const baseCurrency = selectedFile?.baseCurrency;
  useEffect(() => {
    if (!loaded || depotFilter === 'all') return;
    if (!groups.some((g) => g.options.some((o) => o.value === depotFilter))) setDepotFilter('all');
  }, [loaded, depotFilter, groups, setDepotFilter]);
  useEffect(() => {
    if (!baseCurrency || currency === baseCurrency) return;
    const unknown = accountsError instanceof ApiError && accountsError.problem?.code === 'currency-unknown';
    if (unknown || (loaded && !currencies.includes(currency))) setCurrency(baseCurrency);
  }, [baseCurrency, currency, currencies, loaded, accountsError, setCurrency]);
}
