import { useEffect, useRef } from 'react';
import { createOverlayHistory } from '@/lib/overlayHistory';
import { createRepeatTapGuard } from '@/lib/repeatTap';

/** Created on import, so its `popstate` listener runs before the router's. */
export const overlayHistory = createOverlayHistory(window, createRepeatTapGuard(window).surfaceChanged);

/**
 * Back (Android gesture, browser button) runs `close` while `open`, instead of leaving the page. The shared
 * sheets and dialogs do this themselves; only an overlay that is not built on them needs it.
 */
export function useOverlayEntry(open: boolean, close: () => void): void {
  const latest = useRef(close);
  latest.current = close;
  useEffect(() => {
    if (open) return overlayHistory.add({ close: () => latest.current() });
  }, [open]);
}
