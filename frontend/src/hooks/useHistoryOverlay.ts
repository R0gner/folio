import { useCallback, useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

/** Whether this history entry is an open overlay on top of its page (the page itself did not change). */
export function isOverlayEntry(state: unknown): boolean {
  return Boolean((state as { overlay?: string } | null)?.overlay);
}

/**
 * Open state of a page-filling overlay, kept in the history entry: opening adds an entry for the same
 * URL, so Back (Android gesture, browser) closes the overlay instead of leaving the page. Going through
 * the router rather than `history.pushState` leaves no dead entry when the user navigates on while it is
 * open: Back then returns to the open overlay.
 */
export function useHistoryOverlay(id: string): [open: boolean, setOpen: (open: boolean) => void] {
  const navigate = useNavigate();
  const { key, pathname, search, state } = useLocation();
  const open = (state as { overlay?: string } | null)?.overlay === id;
  // Both directions land asynchronously: a double tap must not go back two entries or add two.
  const pending = useRef(false);
  useEffect(() => {
    pending.current = false;
  }, [key]);
  const setOpen = useCallback(
    (next: boolean) => {
      if (next === open || pending.current) return;
      pending.current = true;
      if (next) navigate({ pathname, search }, { state: { ...(state as object | null), overlay: id } });
      else navigate(-1);
    },
    [navigate, open, pathname, search, state, id],
  );
  return [open, setOpen];
}
