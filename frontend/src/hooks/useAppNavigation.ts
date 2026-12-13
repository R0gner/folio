import { useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useRepeatGuard } from '@/hooks/useRepeatGuard';
import { saveRouteScroll } from '@/hooks/useScrollRestoration';
import { accountPath, resolveRoute, securityPath, type SecurityTab } from '@/lib/routes';

/** Nav entry the current view belongs to; passed as `fromTab` when opening a shared entity. */
function useNavRoot(): string {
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
export function useSecurityLinkProps(): (
  uuid: string,
  tab?: SecurityTab,
) => {
  to: string;
  state: { fromTab: string };
  onNavigate: () => void;
} {
  const { pathname } = useLocation();
  const fromTab = useNavRoot();
  return useCallback(
    (uuid: string, tab?: SecurityTab) => ({
      to: securityPath(uuid, tab),
      state: { fromTab },
      onNavigate: () => saveRouteScroll(pathname),
    }),
    [fromTab, pathname],
  );
}

/**
 * Opens a security page from a row, chart slice or sheet action; `tab` deep-links an activity tab. A double
 * click or tap opens it once (one history entry, so Back returns to the list).
 */
export function useOpenSecurity(): (uuid: string, tab?: SecurityTab) => void {
  const navigate = useNavigate();
  const linkProps = useSecurityLinkProps();
  const acceptPress = useRepeatGuard();
  return useCallback(
    (uuid: string, tab?: SecurityTab) => {
      if (!acceptPress()) return;
      const { to, state, onNavigate } = linkProps(uuid, tab);
      onNavigate();
      navigate(to, { state });
    },
    [navigate, linkProps, acceptPress],
  );
}

/** Opens a cash account or depot page from a row elsewhere (e.g. a cash row in Holdings), once per press. */
export function useOpenAccount(): (uuid: string) => void {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const acceptPress = useRepeatGuard();
  return useCallback(
    (uuid: string) => {
      if (!acceptPress()) return;
      saveRouteScroll(pathname);
      navigate(accountPath(uuid));
    },
    [navigate, pathname, acceptPress],
  );
}
