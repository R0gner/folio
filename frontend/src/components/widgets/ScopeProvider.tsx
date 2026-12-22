import { useMemo, type ReactNode } from 'react';
import { PortfolioContext, usePortfolio } from '@/hooks/usePortfolioContext';
import { parseFilter, type ResolvedPeriod } from '@/lib/dashboards';

/** Period and filter for everything inside, where given; the rest keeps coming from the app. */
export function ScopeProvider({ period, filter, children }: { period: ResolvedPeriod | null; filter: string | null; children: ReactNode }) {
  const app = usePortfolio();
  const value = useMemo(() => {
    if (!period && !filter) return app;
    const scoped = { ...app, ...period, ownPeriod: Boolean(period) };
    if (!filter) return scoped;
    const { depot, categories } = parseFilter(filter);
    return { ...scoped, filter, depotFilter: depot, categoryFilter: categories };
  }, [app, period, filter]);
  return <PortfolioContext.Provider value={value}>{children}</PortfolioContext.Provider>;
}
