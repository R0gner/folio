import { useEffect } from 'react';

let locks = 0;

/**
 * Locks page scrolling while `active` (overlays that are not Radix dialogs, e.g. the fullscreen chart).
 * Same mechanism as the Radix lock in `index.css`: <html> is the scroller, so only its overflow changes
 * and the stable scrollbar gutter keeps the layout from moving.
 */
export function useScrollLock(active: boolean) {
  useEffect(() => {
    if (!active) return;
    locks += 1;
    document.documentElement.classList.add('folio-scroll-locked');
    return () => {
      locks -= 1;
      if (locks === 0) document.documentElement.classList.remove('folio-scroll-locked');
    };
  }, [active]);
}
