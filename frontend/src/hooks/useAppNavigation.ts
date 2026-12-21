import { useCallback, type MouseEvent } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { isOverlayEntry } from '@/hooks/useHistoryOverlay';
import { useRepeatGuard } from '@/hooks/useRepeatGuard';
import { saveRouteScroll } from '@/hooks/useScrollRestoration';
import { accountPath, resolveRoute, securityPath, type SecurityTab } from '@/lib/routes';

/** Nav entry the current view belongs to; passed as `fromTab` when opening a shared entity. */
function useNavRoot(): string {
  const { pathname, state } = useLocation();
  return resolveRoute(pathname, state).navRoot;
}

/** Position in the entries the app added to this tab's history; 0 is the first one (React Router's `idx`). */
function historyIndex(): number {
  return (window.history.state as { idx?: number } | null)?.idx ?? 0;
}

/** Jump back to the first history entry under way: the nav entry picked last, and what to do on landing. */
let jump: { to: string; land: () => void } | null = null;
/** The browser drops the oldest of more than 50 entries; the jump then has no target and fires no event. */
const JUMP_TIMEOUT_MS = 1000;

// Added on import, so before the router's listener (window listeners run in the order they were added):
// the router must not render the first entry on the way to the picked one.
window.addEventListener('popstate', (event) => {
  if (!jump) return;
  event.stopImmediatePropagation();
  jump.land();
});

/**
 * Opens a nav entry so that Back leads one level up instead of through every section visited before: the
 * app's history becomes `[Overview, section]`, or `[Overview]` alone, whatever was open. Pass the click
 * event of a link so that opening it in a new tab keeps working.
 */
export function useOpenSection(): (to: string, event?: MouseEvent) => void {
  const navigate = useNavigate();
  const { pathname, search, state } = useLocation();
  return useCallback(
    (to: string, event?: MouseEvent) => {
      if (event) {
        if (event.defaultPrevented || event.button !== 0) return;
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
      }
      if (jump) {
        jump.to = to;
        return;
      }
      const index = historyIndex();
      if (to === pathname + search && index === (to === '/' ? 0 : 1) && !isOverlayEntry(state)) return;

      const rebuild = (section: string) => {
        navigate('/', { replace: true });
        if (section !== '/') navigate(section);
        else window.scrollTo({ top: 0, behavior: 'instant' });
      };
      if (index === 0) {
        rebuild(to);
        return;
      }
      const land = () => {
        window.clearTimeout(timer);
        const section = jump?.to ?? to;
        jump = null;
        rebuild(section);
      };
      const timer = window.setTimeout(land, JUMP_TIMEOUT_MS);
      jump = { to, land };
      window.history.go(-index);
    },
    [navigate, pathname, search, state],
  );
}

/** Back from a detail view: history back when the app has history, else the parent nav entry. */
export function useBack(): () => void {
  const navigate = useNavigate();
  const openSection = useOpenSection();
  const { pathname, state } = useLocation();
  return useCallback(() => {
    if (historyIndex() > 0) navigate(-1);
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
