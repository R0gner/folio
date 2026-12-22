/** A second tap within this time and distance of the first is the same press (a double tap out of habit). */
const REPEAT_MS = 500;
const SAME_SPOT_PX = 24;
/** A finger that moved further has scrolled or swiped. */
const TAP_SLOP_PX = 10;

type TapWindow = Pick<Window, 'addEventListener'>;
interface Point {
  x: number;
  y: number;
}

const apart = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/**
 * The second tap of a double tap does nothing when the first one brought something else under the finger: a sheet,
 * dialog, drawer or a level inside one opened or closed, or the page changed. Only a tap on the same spot counts as
 * the second one, so quick taps elsewhere and on a control that stays (a stepper, a switch) all arrive.
 */
export function createRepeatTapGuard(win: TapWindow): { surfaceChanged: () => void } {
  let start: Point | null = null;
  let last: (Point & { at: number }) | null = null;
  let changed = false;

  win.addEventListener(
    'touchstart',
    (e) => {
      if (!e.isTrusted) return;
      const [touch] = e.touches;
      start = e.touches.length === 1 ? { x: touch.clientX, y: touch.clientY } : null;
    },
    { capture: true, passive: true },
  );
  win.addEventListener(
    'touchend',
    (e) => {
      // An event made by a script never becomes a click, and may come without touches.
      if (!e.isTrusted) return;
      const [touch] = e.changedTouches;
      const tap = { x: touch.clientX, y: touch.clientY, at: e.timeStamp };
      const isTap = start !== null && apart(start, tap) <= TAP_SLOP_PX;
      start = null;
      if (!isTap) {
        last = null;
        return;
      }
      const repeats = last !== null && tap.at - last.at < REPEAT_MS && apart(last, tap) <= SAME_SPOT_PX;
      last = tap;
      // Without the touch's default action the browser sends neither focus nor click.
      if (repeats && changed) e.preventDefault();
      else changed = false;
    },
    { capture: true, passive: false },
  );
  return {
    surfaceChanged: () => {
      changed = true;
    },
  };
}
