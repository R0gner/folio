import { useLayoutEffect, useState, type RefObject } from 'react';

/**
 * CSS height that lets the last block of a page end exactly at the bottom of the visible screen
 * (above the shell's bottom padding), so the page itself never scrolls and only the block's inner
 * list does. Uses `dvh`, so it follows the phone browser's address bar showing and hiding.
 * `undefined` while disabled.
 */
export function useFillViewport(ref: RefObject<HTMLElement | null>, enabled: boolean): string | undefined {
  const [offset, setOffset] = useState<number>();

  useLayoutEffect(() => {
    const el = ref.current;
    if (!enabled || !el) {
      setOffset(undefined);
      return;
    }
    const measure = () => {
      const top = el.getBoundingClientRect().top + window.scrollY;
      const main = el.closest('main');
      const below = main ? parseFloat(getComputedStyle(main).paddingBottom) || 0 : 0;
      setOffset(Math.ceil(top + below));
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [ref, enabled]);

  return offset === undefined ? undefined : `max(320px, calc(100dvh - ${offset}px))`;
}
