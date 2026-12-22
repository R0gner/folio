import { createContext, useContext, useEffect } from 'react';
import type { PageAction } from '@/lib/pageActions';
import type { ShareModel } from '@/lib/shareImage/model';

interface PageActionsContextValue {
  setActions: (actions: readonly PageAction[]) => void;
  setShareModel: (model: ShareModel | null) => void;
  openShareImage: () => void;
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

/**
 * Adds "Share image" to the top bar's ⋯ menu for the view on screen, also without write access. Pass a memoized
 * model, null while there is nothing to share. One view per page may call it with a model. Returns what the menu
 * entry does, for a button of the view itself.
 */
export function useShareImage(model: ShareModel | null): (() => void) | undefined {
  const ctx = useContext(PageActionsContext);
  useEffect(() => {
    if (!ctx || !model) return;
    ctx.setShareModel(model);
    return () => ctx.setShareModel(null);
  }, [ctx, model]);
  return ctx?.openShareImage;
}
