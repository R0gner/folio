import { useEffect, useRef } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';

const scrollPositions = new Map<string, number>();

function storageKey(pathname: string): string {
  return `folio.scroll.${pathname}`;
}

export function saveRouteScroll(pathname: string): void {
  const y = window.scrollY;
  scrollPositions.set(pathname, y);
  try {
    sessionStorage.setItem(storageKey(pathname), String(y));
  } catch {
    // ignore storage errors
  }
}

function readRouteScroll(pathname: string): number {
  const mem = scrollPositions.get(pathname);
  if (mem !== undefined) return mem;
  try {
    const raw = sessionStorage.getItem(storageKey(pathname));
    if (raw) {
      const parsed = Number(raw);
      if (Number.isFinite(parsed) && parsed >= 0) return parsed;
    }
  } catch {
    // ignore
  }
  return 0;
}

/**
 * Bulletproof per-route scroll restoration using `history.scrollRestoration = 'manual'`.
 * - Continuously records `window.scrollY` per pathname in memory + sessionStorage.
 * - On `POP` (Back/Forward), waits via rAF retry loop (up to ~400ms) until the page
 *   has sufficient `scrollHeight` and restores `window.scrollTo({ top: savedY, behavior: 'instant' })`.
 */
export function useScrollRestoration(isReady: boolean): void {
  const { pathname, key: locationKey } = useLocation();
  const navigationType = useNavigationType();
  const restoredForRef = useRef<string | null>(null);

  // Track scroll position continuously while mounted
  useEffect(() => {
    let rafId = 0;
    const onScroll = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        saveRouteScroll(pathname);
        rafId = 0;
      });
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', onScroll);
    };
  }, [pathname]);

  // Restore scroll position on POP navigation once data is ready
  useEffect(() => {
    if (!isReady) return;
    const restoreToken = `${locationKey}:${pathname}:${navigationType}`;
    if (restoredForRef.current === restoreToken) return;
    restoredForRef.current = restoreToken;

    if (navigationType !== 'POP') return;

    const savedY = readRouteScroll(pathname);
    if (savedY <= 0) return;

    let attempts = 0;
    let cancelled = false;
    let rafId = 0;

    const tryRestore = () => {
      if (cancelled) return;
      attempts += 1;
      const docHeight = document.documentElement.scrollHeight;
      if (docHeight >= savedY + 100 || attempts >= 24) {
        window.scrollTo({ top: savedY, behavior: 'instant' });
        return;
      }
      rafId = window.requestAnimationFrame(tryRestore);
    };

    rafId = window.requestAnimationFrame(tryRestore);
    return () => {
      cancelled = true;
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [isReady, pathname, locationKey, navigationType]);
}
