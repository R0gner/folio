import { useCallback, useLayoutEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { parseFilter } from '@/lib/dashboards';
import { DAY_PERIOD, linkedPeriod, SCOPE_PARAMS } from '@/lib/tileLink';

/**
 * Takes over what a link hands to a page and removes it from the URL: from then on the page's own controls count,
 * also after a reload. `names` and `apply` have to be stable.
 */
export function useLinkParams(names: readonly string[], apply: (params: URLSearchParams) => void) {
  const { selectedFileId } = usePortfolio();
  const [params, setParams] = useSearchParams();
  // Opened in a new tab, the file the choice belongs to is not known at first.
  const given = Boolean(selectedFileId) && names.some((name) => params.has(name));
  // Before the page paints, so it never shows its last choice first.
  useLayoutEffect(() => {
    if (!given) return;
    apply(params);
    const rest = new URLSearchParams(params);
    for (const name of names) rest.delete(name);
    setParams(rest, { replace: true });
  }, [given, names, apply, params, setParams]);
}

/** Period and filter of a link (`withScope`) become those of the app. */
export function useLinkedScope() {
  const { setTimeframe, setDayView, setDepotFilter, setCategoryFilter } = usePortfolio();
  const apply = useCallback(
    (params: URLSearchParams) => {
      const period = linkedPeriod(params);
      if (period === DAY_PERIOD) setDayView(true);
      else if (period) setTimeframe(period);
      const filter = params.get('filter');
      if (!filter) return;
      const { depot, categories } = parseFilter(filter);
      setDepotFilter(depot);
      setCategoryFilter(categories);
    },
    [setTimeframe, setDayView, setDepotFilter, setCategoryFilter],
  );
  useLinkParams(SCOPE_PARAMS, apply);
}
