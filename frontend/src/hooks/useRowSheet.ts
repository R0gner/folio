import { useCallback, useRef, type RefObject } from 'react';

export type RowSheetOpener<T> = RefObject<((row: T) => void) | null>;

/**
 * Opens a row's sheet without re-rendering the list: `open` is stable and the selected row lives in
 * `<RowSheet>`, so a tap costs one sheet render instead of a render of every row (long lists).
 */
export function useRowSheet<T>(): { open: (row: T) => void; opener: RowSheetOpener<T> } {
  const opener = useRef<((row: T) => void) | null>(null);
  const open = useCallback((row: T) => opener.current?.(row), []);
  return { open, opener };
}
