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

/** Bounds of a viewport-filling chart: never cramped on a short window, never absurdly tall on a big one. */
const FILL_CHART_MIN_PX = 360;
const FILL_CHART_MAX_PX = 860;

/**
 * Height for the main chart of a desktop page so the page ends at the bottom of the window: the chart
 * takes whatever the content above and below it leaves, clamped to [FILL_CHART_MIN_PX, FILL_CHART_MAX_PX].
 * The space the rest of the page needs does not depend on the chart's own height, so re-measuring after
 * the chart grew gives the same offset and the layout settles in one pass. `undefined` while disabled.
 */
export function useFillChartHeight(ref: RefObject<HTMLElement | null>, enabled: boolean): string | undefined {
  const [offset, setOffset] = useState<number>();

  useLayoutEffect(() => {
    const el = ref.current;
    const main = el?.closest('main');
    const page = main?.firstElementChild;
    if (!enabled || !el || !main || !page) {
      setOffset(undefined);
      return;
    }
    const measure = () => {
      const pageBottom = page.getBoundingClientRect().bottom + window.scrollY;
      const below = parseFloat(getComputedStyle(main).paddingBottom) || 0;
      setOffset(Math.ceil(pageBottom + below - el.getBoundingClientRect().height));
    };
    measure();
    // Content above or below can change after mount (header wraps, a timeframe bar or hint appears).
    const observer = new ResizeObserver(measure);
    observer.observe(page);
    window.addEventListener('resize', measure);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [ref, enabled]);

  return offset === undefined
    ? undefined
    : `clamp(${FILL_CHART_MIN_PX}px, calc(100dvh - ${offset}px), ${FILL_CHART_MAX_PX}px)`;
}
