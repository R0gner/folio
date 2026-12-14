import { useCallback, useMemo } from 'react';
import { persistentStore, usePersistentState } from './usePersistentState';

export interface Draft<T extends object> {
  /** Stored values with the unsaved edits laid over them. */
  values: T;
  set: <K extends keyof T>(field: K, value: T[K]) => void;
  /** Fields whose edited value differs from the stored one (what a save sends). */
  changed: Partial<T>;
  dirty: boolean;
  /** Drops every unsaved edit (Discard, or after a successful save). */
  reset: () => void;
}

const isEmpty = (value: unknown): boolean => isObject(value) && Object.keys(value as object).length === 0;
const isObject = (value: unknown): boolean => typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * Unsaved edits of a data maintenance form, kept per object for the session (form checklist 6): leaving the
 * mask and coming back, or reloading the page, keeps them until Save or Discard. Only edited fields are
 * stored, so a reload of the stored object shows its new values everywhere else.
 */
export function useDraft<T extends object>(key: string, stored: T): Draft<T> {
  // No edits = no entry: an empty draft must not stay behind under a saved object's key (#490).
  const [edits, setEdits] = usePersistentState<Partial<T>>(key, {}, { isValid: isObject, removeWhen: isEmpty });
  const values = useMemo(() => ({ ...stored, ...edits }), [stored, edits]);
  const changed = useMemo(() => {
    const out: Partial<T> = {};
    for (const k of Object.keys(edits) as (keyof T)[]) {
      if (edits[k] !== stored[k]) out[k] = edits[k];
    }
    return out;
  }, [edits, stored]);
  const set = useCallback(
    <K extends keyof T>(field: K, value: T[K]) => setEdits((prev) => ({ ...prev, [field]: value })),
    [setEdits],
  );
  // Clears the stored entry right away: a save that navigates elsewhere (new key) must not leave it behind.
  const reset = useCallback(() => {
    persistentStore.write(key, undefined);
    setEdits({});
  }, [key, setEdits]);
  return { values, set, changed, dirty: Object.keys(changed).length > 0, reset };
}
