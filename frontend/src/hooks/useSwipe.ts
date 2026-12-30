import { useEffect, useRef, type RefObject } from 'react';
import { BELOW_TABLET, matchesMedia } from '@/lib/breakpoints';

/** True when a touch starting at `el` belongs to something that handles horizontal moves itself. */
function ownsHorizontalGesture(el: Element | null): boolean {
  for (let n = el; n && n !== document.body; n = n.parentElement) {
    if (n instanceof HTMLCanvasElement || n.matches('input, textarea, select, [role=dialog], [role=listbox], [role=menu], [data-swipe-ignore]')) {
      return true;
    }
    if (n.scrollWidth > n.clientWidth + 1) {
      const ox = getComputedStyle(n).overflowX;
      if (ox === 'auto' || ox === 'scroll') return true;
    }
  }
  return false;
}

/**
 * Horizontal swipe anywhere on the page (phones only) → previous / next page tab. Ignores gestures
 * that start on charts, horizontal scrollers, fields, open sheets, selects or menus, and mostly-vertical moves.
 */
export function usePageSwipe(enabled: boolean, onSwipe: (direction: 1 | -1) => void): void {
  const handler = useRef(onSwipe);
  handler.current = onSwipe;

  useEffect(() => {
    if (!enabled) return;
    let start: { x: number; y: number; t: number } | null = null;
    const onStart = (e: TouchEvent) => {
      start =
        e.touches.length === 1 && matchesMedia(BELOW_TABLET) && !ownsHorizontalGesture(e.target as Element)
          ? { x: e.touches[0].clientX, y: e.touches[0].clientY, t: e.timeStamp }
          : null;
    };
    const onEnd = (e: TouchEvent) => {
      if (!start) return;
      const dx = e.changedTouches[0].clientX - start.x;
      const dy = e.changedTouches[0].clientY - start.y;
      const fast = e.timeStamp - start.t < 700;
      start = null;
      if (fast && Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.8) handler.current(dx < 0 ? 1 : -1);
    };
    document.addEventListener('touchstart', onStart, { passive: true });
    document.addEventListener('touchend', onEnd, { passive: true });
    return () => {
      document.removeEventListener('touchstart', onStart);
      document.removeEventListener('touchend', onEnd);
    };
  }, [enabled]);
}

/**
 * Drag a bottom sheet down to close it (touch only). Follows the finger while the sheet's scroller
 * is at the top; past 80 px or a quick flick it closes, otherwise it springs back. Leaves a touch on
 * something with its own drag (`data-swipe-ignore`, e.g. a `ReorderList` handle) alone.
 */
export function useSwipeToClose(
  el: HTMLElement | null,
  scroller: RefObject<HTMLElement | null>,
  onClose: () => void,
): void {
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    if (!el) return;
    let startY = 0;
    let startT = 0;
    let dy = 0;
    let tracking = false;

    const reset = () => {
      el.style.transition = 'transform 180ms cubic-bezier(0.32, 0.72, 0, 1)';
      el.style.transform = '';
    };
    const onStart = (e: TouchEvent) => {
      tracking =
        e.touches.length === 1 &&
        matchesMedia(BELOW_TABLET) &&
        (scroller.current?.scrollTop ?? 0) <= 0 &&
        !(e.target as Element).closest('[data-swipe-ignore]');
      startY = e.touches[0].clientY;
      startT = e.timeStamp;
      dy = 0;
    };
    const onMove = (e: TouchEvent) => {
      if (!tracking) return;
      dy = e.touches[0].clientY - startY;
      if (dy <= 0) {
        // Moving up: let the content scroll instead.
        if (dy < -4) tracking = false;
        el.style.transform = '';
        return;
      }
      e.preventDefault();
      el.style.transition = 'none';
      el.style.transform = `translateY(${dy}px)`;
    };
    const onEnd = (e: TouchEvent) => {
      if (!tracking) return;
      tracking = false;
      const flick = dy > 30 && e.timeStamp - startT < 250;
      if (dy > 80 || flick) {
        el.style.transition = '';
        close.current();
      } else if (dy > 0) {
        reset();
      }
    };
    el.addEventListener('touchstart', onStart, { passive: true });
    el.addEventListener('touchmove', onMove, { passive: false });
    el.addEventListener('touchend', onEnd, { passive: true });
    el.addEventListener('touchcancel', reset, { passive: true });
    return () => {
      el.removeEventListener('touchstart', onStart);
      el.removeEventListener('touchmove', onMove);
      el.removeEventListener('touchend', onEnd);
      el.removeEventListener('touchcancel', reset);
    };
  }, [el, scroller]);
}
