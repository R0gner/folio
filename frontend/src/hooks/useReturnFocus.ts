import { useCallback, useEffect, useLayoutEffect, useRef, type RefObject } from 'react';

const TABBABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Remembers what had focus when an overlay opened and returns focus there when it closes. Radix
 * only restores focus to a `Dialog.Trigger`, but most sheets open from a row, a menu item or a
 * button elsewhere; without this, closing them drops keyboard focus to `<body>`.
 *
 * Returns a Radix `onCloseAutoFocus` handler. Runs as a layout effect, so the opener is read before
 * the dialog's focus scope moves focus inside.
 */
export function useReturnFocus(open: boolean): (event: Event) => void {
  const opener = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (!open) return;
    const el = document.activeElement;
    // A menu item is gone when the overlay closes: the button of its menu (Radix names the menu after it) stays.
    const menuButton = document.getElementById(el?.closest('[role="menu"]')?.getAttribute('aria-labelledby') ?? '');
    opener.current = menuButton ?? (el instanceof HTMLElement && el !== document.body ? el : null);
  }, [open]);
  return useCallback((event: Event) => {
    const el = opener.current;
    opener.current = null;
    // If closing the sheet navigated to a view that already focused a field outside the dialog
    // (e.g. More -> New account autoFocus), keep that focus instead of pulling it back to the trigger.
    const active = document.activeElement;
    if (
      active instanceof HTMLElement &&
      active !== document.body &&
      !active.closest('[role="dialog"]') &&
      active !== el
    ) {
      event.preventDefault();
      return;
    }
    // Gone (a row that was removed): keep Radix's default (its trigger, if any).
    if (!el?.isConnected) return;
    event.preventDefault();
    el.focus({ preventScroll: true });
  }, []);
}

/**
 * Focus handling for overlays that are not Radix dialogs (mobile nav drawer, fullscreen chart):
 * moves focus into `container` (which needs `tabIndex={-1}`) when it opens, keeps Tab inside it,
 * and returns focus to the opener when it closes. Escape runs `close`, unless a sheet, dialog, select or
 * menu above the overlay took it: Radix closes the top-most of those and calls `preventDefault`.
 */
export function useOverlayKeyboard(open: boolean, container: RefObject<HTMLElement | null>, close: () => void) {
  const restore = useReturnFocus(open);
  const wasOpen = useRef(false);
  const latestClose = useRef(close);
  latestClose.current = close;

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) latestClose.current();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);

  useEffect(() => {
    const el = container.current;
    if (open && el) {
      wasOpen.current = true;
      el.focus({ preventScroll: true });
      const onKeyDown = (e: KeyboardEvent) => {
        if (e.key !== 'Tab') return;
        const items = [...el.querySelectorAll<HTMLElement>(TABBABLE)].filter((n) => n.getClientRects().length > 0);
        if (items.length === 0) return;
        const first = items[0];
        const last = items[items.length - 1];
        const active = document.activeElement;
        if (!el.contains(active) || (e.shiftKey ? active === first || active === el : active === last)) {
          e.preventDefault();
          (e.shiftKey ? last : first).focus();
        }
      };
      document.addEventListener('keydown', onKeyDown);
      return () => document.removeEventListener('keydown', onKeyDown);
    }
    if (!open && wasOpen.current) {
      wasOpen.current = false;
      // Only when focus is still in the overlay or was dropped: never steal it from where the user went.
      const active = document.activeElement;
      if (!active || active === document.body || el?.contains(active)) restore(new Event('close'));
    }
  }, [open, container, restore]);
}
