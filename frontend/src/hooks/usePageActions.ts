import { createContext, useContext, useEffect } from 'react';
import type { PageAction } from '@/lib/pageActions';

interface PageActionsContextValue {
  setActions: (actions: readonly PageAction[]) => void;
}

export const PageActionsContext = createContext<PageActionsContextValue | null>(null);

/**
 * Puts the actions of the object a page shows into the top bar's ⋯ menu while the page is mounted.
 * Pass a memoized array; an empty array (no write access, data still loading) shows no menu.
 */
export function usePageActions(actions: readonly PageAction[]): void {
  const ctx = useContext(PageActionsContext);
  useEffect(() => {
    if (!ctx) return;
    ctx.setActions(actions);
    return () => ctx.setActions([]);
  }, [ctx, actions]);
}
