import { useEffect, useMemo } from 'react';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useAccountsQuery } from '@/hooks/useQueries';

const COMMON_CURRENCIES = ['EUR', 'USD', 'CHF', 'GBP', 'JPY', 'CAD', 'AUD'];

export interface ScopeOption {
  value: string;
  label: string;
}

/** Choices of the global filter's scope (depots, accounts) and of the reporting currency. */
export function useScopeOptions() {
  const { selectedFile } = usePortfolio();
  const { data: accountsData } = useAccountsQuery();
  return useMemo(() => {
    const set = new Set<string>(COMMON_CURRENCIES);
    if (selectedFile?.baseCurrency) set.add(selectedFile.baseCurrency);
    for (const acc of accountsData?.accounts ?? []) if (acc.currency) set.add(acc.currency);
    const portfolios: ScopeOption[] = (accountsData?.portfolios ?? [])
      .filter((p) => !p.retired)
      .map((p) => ({ value: p.uuid, label: p.name }));
    const accounts: ScopeOption[] = (accountsData?.accounts ?? [])
      .filter((a) => !a.retired)
      .map((a) => ({ value: a.uuid, label: `${a.name} (${a.currency})` }));
    return { currencies: Array.from(set), portfolios, accounts, loaded: Boolean(accountsData) };
  }, [selectedFile, accountsData]);
}

/**
 * Falls back to "All" when the depot/account filter points at an item the file no longer offers
 * (retired or deleted), as a reload does; otherwise the scope stays applied with a blank label.
 */
export function useStaleScopeReset() {
  const { depotFilter, setDepotFilter } = usePortfolio();
  const { portfolios, accounts, loaded } = useScopeOptions();
  useEffect(() => {
    if (!loaded || depotFilter === 'all') return;
    if (!portfolios.some((o) => o.value === depotFilter) && !accounts.some((o) => o.value === depotFilter)) {
      setDepotFilter('all');
    }
  }, [loaded, depotFilter, portfolios, accounts, setDepotFilter]);
}
