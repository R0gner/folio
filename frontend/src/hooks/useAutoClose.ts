import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { FROM_TABLET } from '@/lib/breakpoints';

/**
 * Closes an open overlay when the route changes (a link in or behind it) and, for `phoneOnly`
 * sheets, when the layout switches to desktop. Sheets owned by the app shell outlive the page.
 */
export function useAutoClose(open: boolean, onOpenChange: (open: boolean) => void, phoneOnly = false) {
  const { pathname } = useLocation();
  const desktop = useMediaQuery(FROM_TABLET);
  const openedOn = useRef(pathname);
  useEffect(() => {
    if (!open) {
      openedOn.current = pathname;
      return;
    }
    if (pathname !== openedOn.current || (phoneOnly && desktop)) onOpenChange(false);
  }, [open, pathname, phoneOnly, desktop, onOpenChange]);
}
