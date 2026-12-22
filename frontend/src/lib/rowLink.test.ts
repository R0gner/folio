import { describe, expect, it, vi } from 'vitest';
import type { KeyboardEvent, MouseEvent } from 'react';
import { rowHandlers } from './rowLink';

const mouse = (init: Partial<MouseEvent>, control = false) =>
  ({ button: 0, preventDefault: vi.fn(), target: { closest: () => (control ? {} : null) }, ...init }) as unknown as MouseEvent<HTMLElement>;
const key = (init: Partial<KeyboardEvent>) => ({ preventDefault: vi.fn(), ...init }) as unknown as KeyboardEvent<HTMLElement>;

function row(href: string | undefined) {
  const press = vi.fn();
  const open = vi.fn();
  return { press, open, on: rowHandlers(href, press, open) };
}

describe('rowHandlers', () => {
  it('opens the row in place on a plain click and on Enter or Space', () => {
    const { press, open, on } = row('/securities/a');
    on.onClick?.(mouse({}));
    on.onKeyDown?.(key({ key: 'Enter' }));
    on.onKeyDown?.(key({ key: ' ' }));
    on.onKeyDown?.(key({ key: 'Tab' }));
    expect(press).toHaveBeenCalledTimes(3);
    expect(open).not.toHaveBeenCalled();
  });

  it('opens the address in a new tab on Ctrl or Cmd and on the middle button', () => {
    const { press, open, on } = row('/securities/a');
    on.onClick?.(mouse({ ctrlKey: true }));
    on.onClick?.(mouse({ metaKey: true }));
    on.onKeyDown?.(key({ key: 'Enter', ctrlKey: true }));
    on.onAuxClick?.(mouse({ button: 1 }));
    expect(open.mock.calls).toEqual([['/securities/a'], ['/securities/a'], ['/securities/a'], ['/securities/a']]);
    expect(press).not.toHaveBeenCalled();
  });

  it('leaves the right button and controls inside the row alone', () => {
    const { open, on } = row('/securities/a');
    on.onAuxClick?.(mouse({ button: 2 }));
    on.onAuxClick?.(mouse({ button: 1 }, true));
    expect(open).not.toHaveBeenCalled();
  });

  it('acts in place when the row has no address', () => {
    const { press, on } = row(undefined);
    on.onClick?.(mouse({ ctrlKey: true }));
    expect(press).toHaveBeenCalledOnce();
    expect(on.onAuxClick).toBeUndefined();
  });
});
