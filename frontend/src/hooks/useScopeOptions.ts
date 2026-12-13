import { useEffect, useMemo } from 'react';
import { ApiError } from '@/api/client';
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
 * Likewise the reporting currency falls back to the file's base currency when it is not offered
 * (any more) or the server does not know it.
 */
export function useStaleScopeReset() {
  const { depotFilter, setDepotFilter, currency, setCurrency, selectedFile } = usePortfolio();
  const { portfolios, accounts, currencies, loaded } = useScopeOptions();
  const { error: accountsError } = useAccountsQuery();
  const baseCurrency = selectedFile?.baseCurrency;
  useEffect(() => {
    if (!loaded || depotFilter === 'all') return;
    if (!portfolios.some((o) => o.value === depotFilter) && !accounts.some((o) => o.value === depotFilter)) {
      setDepotFilter('all');
    }
  }, [loaded, depotFilter, portfolios, accounts, setDepotFilter]);
  useEffect(() => {
    if (!baseCurrency || currency === baseCurrency) return;
    const unknown = accountsError instanceof ApiError && accountsError.problem?.code === 'currency-unknown';
    if (unknown || (loaded && !currencies.includes(currency))) setCurrency(baseCurrency);
  }, [baseCurrency, currency, currencies, loaded, accountsError, setCurrency]);
}
