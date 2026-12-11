import { useCallback, useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { saveRouteScroll } from '@/hooks/useScrollRestoration';
import { resolveRoute, securityPath } from '@/lib/routes';

/** Nav entry the current view belongs to; passed as `fromTab` when opening a shared entity. */
export function useNavRoot(): string {
  const { pathname, state } = useLocation();
  return resolveRoute(pathname, state).navRoot;
}

/** Back from a detail view: history back when the app has history, else the parent nav entry. */
export function useBack(): () => void {
  const navigate = useNavigate();
  const { pathname, state } = useLocation();
  return useCallback(() => {
    const historyState = window.history.state as { idx?: number } | null;
    if (historyState && typeof historyState.idx === 'number' && historyState.idx > 0) {
      navigate(-1);
    } else {
      navigate(resolveRoute(pathname, state).navRoot);
    }
  }, [navigate, pathname, state]);
}

/** Link target + state + scroll bookkeeping for opening a security from any list. */
export function useSecurityLinkProps(): (uuid: string) => {
  to: string;
  state: { fromTab: string };
  onNavigate: () => void;
} {
  const { pathname } = useLocation();
  const fromTab = useNavRoot();
  return useCallback(
    (uuid: string) => ({
      to: securityPath(uuid),
      state: { fromTab },
      onNavigate: () => saveRouteScroll(pathname),
    }),
    [fromTab, pathname],
  );
}

/** Imperative variant of `SecurityLink` (row clicks, chart slices). */
export function useOpenSecurity(): (uuid: string) => void {
  const navigate = useNavigate();
  const linkProps = useSecurityLinkProps();
  return useCallback(
    (uuid: string) => {
      const { to, state, onNavigate } = linkProps(uuid);
      onNavigate();
      navigate(to, { state });
    },
    [navigate, linkProps],
  );
}

/**
 * Compact top-bar title without a large title in the content. Only for in-place sub-views that
 * are not a page of their own (the Dividends per-security view, see AGENTS.md); pages use `PageHeader`.
 */
export function useBarTitle(title: string | null): void {
  const { setDetailTitle } = usePortfolio();
  useEffect(() => {
    setDetailTitle(title);
    return () => setDetailTitle(null);
  }, [title, setDetailTitle]);
}
