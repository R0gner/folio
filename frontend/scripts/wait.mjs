/**
 * Polls a condition until it becomes truthy, at most `timeout` ms, with `interval` as the poll interval.
 * Verification scripts wait for a signal (locator, aria-busy, request finished, rendered chart) via this
 * helper; the `fixed-wait` convention rule exempts this file and rejects every other sleep promise.
 */
export async function waitUntil(condition, { timeout = 5000, interval = 50, label = 'condition' } = {}) {
  const deadline = Date.now() + timeout;
  for (;;) {
    const value = await condition();
    if (value) return value;
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new Error(`Timed out after ${timeout} ms waiting for ${label}`);
    await new Promise((resolve) => setTimeout(resolve, Math.min(interval, remaining)));
  }
}
