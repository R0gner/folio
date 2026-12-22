import type { HTMLAttributes, KeyboardEvent, MouseEvent } from 'react';
import { withFile } from '@/lib/newTabFile';

type RowHandlers = Pick<HTMLAttributes<HTMLElement>, 'onClick' | 'onMouseDown' | 'onAuxClick' | 'onKeyDown'>;

/** The press belongs to a control inside the row (the remove button). */
const onControl = (e: MouseEvent) => (e.target as Element).closest('button, a, input') !== null;

/** Opens a page of the app in a new tab, behind this one where the browser allows it. */
function openInNewTab(path: string): void {
  const link = document.createElement('a');
  link.href = withFile(import.meta.env.BASE_URL.replace(/\/$/, '') + path);
  link.target = '_blank';
  link.rel = 'noopener';
  // The browser decides by the modifiers: Ctrl (Cmd on a Mac) is its own way to open a tab in the background.
  link.dispatchEvent(new MouseEvent('click', { ctrlKey: true, metaKey: true }));
}

/**
 * Mouse and keyboard of a list row. A row with an address (`href`, a path of the app) opens in a new tab
 * on Ctrl/Cmd+click, middle click and Ctrl/Cmd+Enter, as a link does. It is no `<a>`: a table row cannot be
 * one, and a link laid over the row would cover its buttons and tooltips.
 */
export function rowHandlers(href: string | undefined, press: () => void, open: (path: string) => void = openInNewTab): RowHandlers {
  const activate = (e: MouseEvent | KeyboardEvent) => (href && (e.ctrlKey || e.metaKey) ? open(href) : press());
  return {
    onClick: activate,
    onKeyDown: (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      activate(e);
    },
    ...(href && {
      // Without this a middle press starts the browser's autoscroll.
      onMouseDown: (e: MouseEvent) => {
        if (e.button === 1 && !onControl(e)) e.preventDefault();
      },
      onAuxClick: (e: MouseEvent) => {
        if (e.button === 1 && !onControl(e)) open(href);
      },
    }),
  };
}
