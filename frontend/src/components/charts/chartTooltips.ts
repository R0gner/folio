// Shared pub/sub registry ensuring only ONE chart tooltip is active at any time
// and allowing drawers / scroll events to dismiss all tooltips + crosshairs immediately.
const chartRegistry = new Map<string, () => void>();
let scrollListenerAttached = false;

export function dismissAllChartTooltips(exceptId?: string): void {
  for (const [id, hideFn] of chartRegistry.entries()) {
    if (id !== exceptId) {
      hideFn();
    }
  }
}

function ensureGlobalScrollDismiss(): void {
  if (scrollListenerAttached || typeof window === 'undefined') return;
  scrollListenerAttached = true;
  window.addEventListener(
    'scroll',
    () => {
      dismissAllChartTooltips();
    },
    { passive: true, capture: true },
  );
}

export function registerChartTooltip(id: string, hide: () => void): void {
  ensureGlobalScrollDismiss();
  chartRegistry.set(id, hide);
}

export function unregisterChartTooltip(id: string): void {
  chartRegistry.delete(id);
}
