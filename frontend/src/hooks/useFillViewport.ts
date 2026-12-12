import { useLayoutEffect, useState, type RefObject } from 'react';

/**
 * Height that lets the last block of a page end exactly at the bottom of the viewport (above the
 * shell's bottom padding), so the page itself no longer scrolls and only the block's inner list does.
 * `undefined` while disabled.
 */
export function useFillViewport(ref: RefObject<HTMLElement | null>, enabled: boolean): number | undefined {
  const [height, setHeight] = useState<number>();

  useLayoutEffect(() => {
    const el = ref.current;
    if (!enabled || !el) {
      setHeight(undefined);
      return;
    }
    const measure = () => {
      const rect = el.getBoundingClientRect();
      const top = rect.top + window.scrollY;
      const main = el.closest('main');
      const below = main ? parseFloat(getComputedStyle(main).paddingBottom) || 0 : 0;
      setHeight(Math.max(320, Math.floor(window.innerHeight - top - below)));
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [ref, enabled]);

  return height;
}
