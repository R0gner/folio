import { useSyncExternalStore } from 'react';

/** Live `matchMedia` result (re-renders only when the query flips). */
export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (notify) => {
      const mq = window.matchMedia(query);
      mq.addEventListener('change', notify);
      return () => mq.removeEventListener('change', notify);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}

/** Tailwind `md` breakpoint: desktop table layouts. */
export const DESKTOP_QUERY = '(min-width: 768px)';

/** Tailwind `lg` breakpoint: two-pane split layouts (`SplitView` / `MaskLayout`). */
export const SPLIT_QUERY = '(min-width: 1024px)';
