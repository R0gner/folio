import { useCallback, type MouseEvent } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { overlayHistory } from '@/hooks/useOverlayEntry';
import { useRepeatGuard } from '@/hooks/useRepeatGuard';
import { saveRouteScroll } from '@/hooks/useScrollRestoration';
import { accountPath, resolveRoute, securityPath, type SecurityTab } from '@/lib/routes';

/** Nav entry the current view belongs to; passed as `fromTab` when opening a shared entity. */
function useNavRoot(): string {
  const { pathname, state } = useLocation();
  return resolveRoute(pathname, state).navRoot;
}

/** The nav entry picked last, while the history is on its way back to the first entry. */
let nextSection: string | null = null;

/**
 * Opens a nav entry so that Back leads one level up instead of through every section visited before: the
 * app's history becomes `[Overview, section]`, or `[Overview]` alone, whatever was open. Pass the click
 * event of a link so that opening it in a new tab keeps working.
 */
export function useOpenSection(): (to: string, event?: MouseEvent) => void {
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  return useCallback(
    (to: string, event?: MouseEvent) => {
      if (event) {
        if (event.defaultPrevented || event.button !== 0) return;
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
      }
      if (nextSection !== null) {
        nextSection = to;
        return;
      }
      if (to === pathname + search && overlayHistory.pageIndex() === (to === '/' ? 0 : 1)) {
        // Already there: only an overlay beside the navigation (the fullscreen chart) gives way.
        overlayHistory.closeAll();
        return;
      }

      nextSection = to;
      overlayHistory.rewind(() => {
        const section = nextSection ?? to;
        nextSection = null;
        if (section !== '/' && overlayHistory.pageIndex() === 1 && overlayHistory.startsAt('/')) {
          navigate(section, { replace: true });
          window.scrollTo({ top: 0, behavior: 'instant' });
          return;
        }
        navigate('/', { replace: true });
        if (section !== '/') navigate(section);
        else window.scrollTo({ top: 0, behavior: 'instant' });
        // Stops above the Overview where it can: a Back pressed meanwhile then still ends inside the app.
      }, to !== '/' && overlayHistory.startsAt('/') ? 1 : 0);
    },
    [navigate, pathname, search],
  );
}

/** Back from a detail view: history back when the app has history, else the parent nav entry. */
export function useBack(): () => void {
  const navigate = useNavigate();
  const openSection = useOpenSection();
  const { pathname, state } = useLocation();
  return useCallback(() => {
    if (overlayHistory.pageIndex() > 0) navigate(-1);
    else openSection(resolveRoute(pathname, state).navRoot);
  }, [navigate, openSection, pathname, state]);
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
