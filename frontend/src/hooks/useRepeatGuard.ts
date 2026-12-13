import { useCallback, useRef } from 'react';

/** A second press within this time counts as a repeat of the first (double click, double tap). */
export const REPEAT_PRESS_MS = 500;

/**
 * Lets a press through and drops the repeats that follow it within {@link REPEAT_PRESS_MS}. The second
 * click of a double click lands before React has re-rendered (a busy flag is not set yet) or on whatever
 * moved under the pointer meanwhile (the next row, the level just drilled into). Returns whether the
 * press may run.
 */
export function useRepeatGuard(): () => boolean {
  const last = useRef(Number.NEGATIVE_INFINITY);
  return useCallback(() => {
    const now = performance.now();
    if (now - last.current < REPEAT_PRESS_MS) return false;
    last.current = now;
    return true;
  }, []);
}
