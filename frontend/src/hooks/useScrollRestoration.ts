import { useLayoutEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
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

/** Frames without a request or a longer page after which the saved position counts as out of reach. */
const SETTLED_FRAMES = 24;
const USER_INPUT = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;

/**
 * Per-route scroll position (`history.scrollRestoration` is `manual`): recorded per pathname in memory and
 * sessionStorage, restored on Back/Forward and on a reload once no query is fetching. A list that starts
 * with its first rows again is followed to its end, where it loads or reveals more, until the page is long
 * enough. Input from the user ends that, and the place the page is at then counts as the one it was left at.
 *
 * Layout effects: once the new page is in the document the browser may cut the scroll position to its length, and
 * that scroll event must already count for the new route, not overwrite the position of the one that was left.
 */
export function useScrollRestoration(): void {
  const { pathname, key: locationKey } = useLocation();
  const navigationType = useNavigationType();
  const queryClient = useQueryClient();
  const restoring = useRef(false);
  const shown = useRef(pathname);

  // Track scroll position continuously while mounted
  useLayoutEffect(() => {
    let rafId = 0;
    const onScroll = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        if (!restoring.current) saveRouteScroll(pathname);
        rafId = 0;
      });
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', onScroll);
    };
  }, [pathname]);

  useLayoutEffect(() => {
    const changed = shown.current !== pathname;
    shown.current = pathname;
    if (navigationType !== 'POP') return;
    const savedY = readRouteScroll(pathname);
    if (savedY <= 0) {
      // Left at its top: the page before may have been scrolled.
      if (changed) window.scrollTo({ top: 0, behavior: 'instant' });
      return;
    }

    let rafId = 0;
    let settled = 0;
    let lastEnd = 0;
    const stop = () => {
      restoring.current = false;
      window.cancelAnimationFrame(rafId);
      for (const type of USER_INPUT) window.removeEventListener(type, onInput);
    };
    const onInput = () => {
      stop();
      // Without a scroll event nothing else replaces the old position. Only in memory: a second reload while
      // the page still loads (a key or a pull, so input too) restores it from the storage.
      scrollPositions.set(pathname, window.scrollY);
    };
    const step = () => {
      rafId = window.requestAnimationFrame(step);
      // Live quotes are asked for again and again and add nothing to the length of a page.
      if (queryClient.isFetching({ predicate: (q) => q.queryKey[0] !== 'live' }) > 0) {
        settled = 0;
        return;
      }
      const end = document.documentElement.scrollHeight - window.innerHeight;
      settled = end > lastEnd ? 0 : settled + 1;
      lastEnd = end;
      window.scrollTo({ top: Math.min(savedY, end), behavior: 'instant' });
      if (end >= savedY || settled >= SETTLED_FRAMES) stop();
    };

    restoring.current = true;
    for (const type of USER_INPUT) window.addEventListener(type, onInput, { passive: true });
    rafId = window.requestAnimationFrame(step);
    return stop;
  }, [pathname, locationKey, navigationType, queryClient]);
}
