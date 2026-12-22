import { beforeEach, describe, expect, it } from 'vitest';
import { createRepeatTapGuard } from './repeatTap';

type Listener = (e: unknown) => void;
let listeners: Record<string, Listener>;
let guard: ReturnType<typeof createRepeatTapGuard>;

const touches = (clientX: number, clientY: number) => [{ clientX, clientY }];

/** Whether a touch that ends at `at` ms becomes a click. */
function touch(at: number, x = 100, y = 100, movedBy = 0): boolean {
  let clicks = true;
  listeners.touchstart({ isTrusted: true, touches: touches(x, y - movedBy) });
  listeners.touchend({ isTrusted: true, changedTouches: touches(x, y), timeStamp: at, preventDefault: () => (clicks = false) });
  return clicks;
}

beforeEach(() => {
  listeners = {};
  guard = createRepeatTapGuard({
    addEventListener: (type: string, listener: unknown) => (listeners[type] = listener as Listener),
  } as unknown as Parameters<typeof createRepeatTapGuard>[0]);
});

describe('createRepeatTapGuard', () => {
  it('drops every repeat of a tap that changed what is under the finger', () => {
    expect(touch(0)).toBe(true);
    guard.surfaceChanged();
    expect(touch(150, 104, 98)).toBe(false);
    expect(touch(300)).toBe(false);
  });
  it('lets quick taps through while nothing changed', () => {
    expect([touch(0), touch(120), touch(240)]).toEqual([true, true, true]);
  });
  it('lets a quick tap elsewhere through after a change', () => {
    touch(0);
    guard.surfaceChanged();
    expect(touch(150, 100, 160)).toBe(true);
  });
  it('lets a later tap on the same spot through', () => {
    touch(0);
    guard.surfaceChanged();
    expect(touch(600)).toBe(true);
  });
  it('does not take a swipe that closed a sheet for a first tap', () => {
    touch(0, 100, 100, 80);
    guard.surfaceChanged();
    expect(touch(150)).toBe(true);
  });
  it('ignores an event made by a script', () => {
    listeners.touchstart({ isTrusted: false });
    listeners.touchend({ isTrusted: false, timeStamp: 0 });
    expect(touch(100)).toBe(true);
  });
});
