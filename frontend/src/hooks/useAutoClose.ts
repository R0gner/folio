import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { FROM_DESKTOP, FROM_TABLET } from '@/lib/breakpoints';

/** The layout from which a control and the sheet it opens are gone. */
export type LayoutWidth = 'tablet' | 'desktop';

/**
 * Closes an open overlay when the route changes (a link in or behind it) and, with `onlyBelow`, when the
 * viewport reaches that layout. Sheets owned by the app shell outlive the page.
 */
export function useAutoClose(open: boolean, onOpenChange: (open: boolean) => void, onlyBelow?: LayoutWidth) {
  const { pathname } = useLocation();
  const reached = useMediaQuery(onlyBelow === 'desktop' ? FROM_DESKTOP : FROM_TABLET);
  const openedOn = useRef(pathname);
  useEffect(() => {
    if (!open) {
      openedOn.current = pathname;
      return;
    }
    if (pathname !== openedOn.current || (onlyBelow && reached)) onOpenChange(false);
  }, [open, pathname, onlyBelow, reached, onOpenChange]);
}
