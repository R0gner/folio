import type { Navigator } from 'react-router-dom';

/** An open sheet, dialog or drawer (or a sub-level inside one); `close` is what Back does to it. */
export interface Overlay {
  close: () => void;
}

/** What the router (`idx`, `key`) and this module (`overlays`) keep in a history entry. */
interface EntryState {
  idx?: number;
  key?: string;
  /** How many open overlays the entry stands for; the page's own entry has none. */
  overlays?: number;
}

type HistoryWindow = Pick<Window, 'addEventListener' | 'setTimeout' | 'clearTimeout'> & {
  history: Pick<History, 'state' | 'go' | 'pushState' | 'replaceState'>;
  location: Pick<Location, 'pathname'>;
};

/** A traversal without a target (the browser drops the oldest of more than 50 entries) fires no event. */
const TRAVERSAL_TIMEOUT_MS = 1000;

/**
 * Gives every open overlay its own history entry on top of the page's, so Back closes the top-most one.
 * The entries are copies of the page's entry that the router never hears about: opening a sheet renders
 * nothing but the sheet. `settle` keeps their number equal to the number of open overlays, however these
 * were closed, and removes them before the router navigates, so none is left between two pages.
 *
 * One entry per overlay, added when it opens: Chrome's Back skips entries added without a tap, so an entry
 * put back after each Back would not hold.
 *
 * `onSurfaceChange` runs when an overlay opened or closed and when the page changed.
 */
export function createOverlayHistory(win: HistoryWindow, onSurfaceChange: () => void = () => {}) {
  const open: Overlay[] = [];
  /** Router navigations wait here until the overlay entries are gone. */
  const waiting: (() => void)[] = [];
  /** Our own step through the history, under way; `land` runs instead of the router's handling. */
  let traversal: { land?: () => void; timer: number } | null = null;

  const entry = () => (win.history.state ?? {}) as EntryState;
  const depth = () => entry().overlays ?? 0;
  /** The entry the router shows; its overlay entries carry the same key. */
  let shown = { key: entry().key, path: win.location.pathname };
  /** Path of the app's first entry; null after a reload further in, until that entry is shown again. */
  let first: string | null = null;
  const noteFirst = () => {
    if ((entry().idx ?? 0) - depth() === 0) first = win.location.pathname;
  };
  noteFirst();

  const traverse = (delta: number, land?: () => void, miss = land) => {
    const giveUp = () => {
      traversal = null;
      miss?.();
      settle();
    };
    traversal = { land, timer: win.setTimeout(giveUp, TRAVERSAL_TIMEOUT_MS) };
    win.history.go(delta);
  };
  /** Without the page's entry below (dropped by the browser), the overlay's entry becomes the page's. */
  const adoptEntry = () => win.history.replaceState({ ...entry(), overlays: 0 }, '');

  /** The router moved to another entry. Overlays do not outlive their page (see `useAutoClose`). */
  const follow = () => {
    const path = win.location.pathname;
    if (path !== shown.path) {
      open.length = 0;
      onSurfaceChange();
    }
    shown = { key: entry().key, path };
    noteFirst();
  };

  const settle = () => {
    while (!traversal) {
      const missing = (waiting.length > 0 ? 0 : open.length) - depth();
      if (missing < 0) {
        traverse(missing, undefined, adoptEntry);
      } else if (waiting.length > 0) {
        waiting.shift()?.();
      } else if (missing > 0) {
        const state = entry();
        win.history.pushState({ ...state, idx: (state.idx ?? 0) + 1, overlays: depth() + 1 }, '');
      } else {
        return;
      }
    }
  };

  const run = (step: () => void) => {
    waiting.push(step);
    settle();
  };
  const navigation = (step: () => void) =>
    run(() => {
      step();
      follow();
    });

  // Registered before the router's listener (window listeners run in the order they were added).
  win.addEventListener('popstate', (event) => {
    const own = traversal;
    traversal = null;
    if (own) win.clearTimeout(own.timer);
    // The user's Back (or a jump in the history menu); Forward onto a closed overlay's entry closes nothing
    // and `settle` returns from it.
    else for (const overlay of open.slice(depth()).reverse()) overlay.close();

    const samePage = entry().key === shown.key;
    if (samePage || own?.land) event.stopImmediatePropagation();
    else follow();
    own?.land?.();
    // After React has rendered the closed overlay: one that refused to close (busy) gets its entry back.
    queueMicrotask(settle);
  });
  // A reload with an open sheet starts on the sheet's entry, but without the sheet.
  settle();

  return {
    /** Adds the entry of an overlay that opened; returns the function that removes it when it closed. */
    add(overlay: Overlay): () => void {
      open.push(overlay);
      onSurfaceChange();
      // Deferred, so an overlay replaced by another in one render (or StrictMode's second effect run) keeps
      // the entry instead of going back and adding it again.
      queueMicrotask(settle);
      return () => {
        const i = open.indexOf(overlay);
        if (i !== -1) open.splice(i, 1);
        onSurfaceChange();
        queueMicrotask(settle);
      };
    },

    closeAll() {
      for (const overlay of [...open].reverse()) overlay.close();
    },

    /** Position of the page in the entries the app added to this tab's history; 0 is the first one. */
    pageIndex: () => (entry().idx ?? 0) - depth(),

    /** Whether the app's first entry is known to be this page. */
    startsAt: (path: string) => first === path,

    /** Goes back to the entry at `index` (the app's first one) without rendering it, then runs `land`. */
    rewind(land: () => void, index = 0) {
      run(() => {
        const steps = (entry().idx ?? 0) - index;
        if (steps > 0) traverse(-steps, land);
        else land();
      });
    },

    /** The router's navigator, with every navigation starting from the page's own entry. */
    wrap: (navigator: Navigator): Navigator => ({
      ...navigator,
      push: (...args) => navigation(() => navigator.push(...args)),
      replace: (...args) => navigation(() => navigator.replace(...args)),
      go: (delta) => run(() => traverse(delta)),
    }),
  };
}
