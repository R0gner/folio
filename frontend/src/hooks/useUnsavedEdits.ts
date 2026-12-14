import { useEffect, useSyncExternalStore } from 'react';

// Masks with unsaved changes: while any is open, switching the portfolio file is locked (it would drop them).
let open = 0;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

/** A mask reports that it holds unsaved changes (or an unsaved new item). */
export function useReportUnsavedEdits(unsaved: boolean): void {
  useEffect(() => {
    if (!unsaved) return;
    open += 1;
    notify();
    return () => {
      open -= 1;
      notify();
    };
  }, [unsaved]);
}

/** Some mask holds unsaved changes. */
export function useHasUnsavedEdits(): boolean {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => open > 0,
  );
}
