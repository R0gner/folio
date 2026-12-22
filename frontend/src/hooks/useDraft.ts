import { useCallback, useMemo } from 'react';
import { persistentStore, usePersistentState } from './usePersistentState';

export interface Draft<T extends object> {
  /** Stored values with the unsaved edits laid over them. */
  values: T;
  set: <K extends keyof T>(field: K, value: T[K]) => void;
  /** Fields whose edited value differs from the stored one (what a save sends). */
  changed: Partial<T>;
  dirty: boolean;
  /** Drops every unsaved edit (Discard). */
  reset: () => void;
  /** Takes the stored edits away while a save runs; the returned function puts them back (`holdStoredDraft`). */
  hold: () => () => void;
  /**
   * Runs the mutation that saves (or deletes) what the draft is about and settles the draft with it, also when the
   * mask is left while it runs. The callbacks only run while the mask is open, like those of `mutate`.
   */
  save: <V, R>(mutation: DraftMutation<V, R>, variables: V, callbacks?: SaveCallbacks<R>) => void;
}

interface SaveCallbacks<R> {
  onSuccess?: (result: R) => void;
  onError?: () => void;
  /** Further drafts the same mutation saves. */
  also?: readonly Pick<Draft<object>, 'reset' | 'hold'>[];
}

/** The part of a TanStack mutation `Draft.save` needs. */
interface DraftMutation<V, R> {
  mutateAsync: (variables: V, callbacks: { onSuccess: (result: R) => void; onError: () => void }) => Promise<R>;
}

export interface DraftOptions {
  /** Also removes every stored key with this prefix (a draft whose key ends in the UI locale). */
  clearPrefix?: string;
}

const isEmpty = (value: unknown): boolean => isObject(value) && Object.keys(value as object).length === 0;
const isObject = (value: unknown): boolean => typeof value === 'object' && value !== null && !Array.isArray(value);

/** Lists and objects by content: a list put back in its old order is no change. */
export const sameValue = (a: unknown, b: unknown): boolean =>
  a === b || (typeof a === 'object' && typeof b === 'object' && JSON.stringify(a) === JSON.stringify(b));

/** Drops a draft under `key` and every further locale variant of it (Save and Discard). */
export function clearStoredDraft(key: string, clearPrefix?: string): void {
  persistentStore.write(key, undefined);
  if (clearPrefix) persistentStore.removePrefix(clearPrefix);
}

/**
 * Takes a draft out of the storage while its save runs: opened again in the meantime, the mask starts empty instead
 * of with what is being saved. After a failed save the returned function puts it back, unless there is a newer one.
 */
export function holdStoredDraft(key: string, clearPrefix?: string): () => void {
  const held = persistentStore.read<unknown>(key, undefined);
  clearStoredDraft(key, clearPrefix);
  return () => {
    if (held !== undefined && persistentStore.read<unknown>(key, undefined) === undefined) persistentStore.write(key, held);
  };
}

/**
 * Unsaved edits of a data maintenance form, kept per object for the session (form checklist 6): leaving the
 * mask and coming back, or reloading the page, keeps them until Save or Discard. Only edited fields are
 * stored, so a reload of the stored object shows its new values everywhere else.
 */
export function useDraft<T extends object>(key: string, stored: T, opts: DraftOptions = {}): Draft<T> {
  const { clearPrefix } = opts;
  // No edits = no entry: an empty draft must not stay behind under a saved object's key (#490).
  const [edits, setEdits] = usePersistentState<Partial<T>>(key, {}, { isValid: isObject, removeWhen: isEmpty });
  const values = useMemo(() => ({ ...stored, ...edits }), [stored, edits]);
  const changed = useMemo(() => {
    const out: Partial<T> = {};
    for (const k of Object.keys(edits) as (keyof T)[]) {
      if (!sameValue(edits[k], stored[k])) out[k] = edits[k];
    }
    return out;
  }, [edits, stored]);
  const set = useCallback(
    <K extends keyof T>(field: K, value: T[K]) => setEdits((prev) => ({ ...prev, [field]: value })),
    [setEdits],
  );
  // Clears the stored entry right away: a save that navigates elsewhere (new key) must not leave it
  // behind, nor a draft kept under another UI locale's key (#536).
  const reset = useCallback(() => {
    clearStoredDraft(key, clearPrefix);
    setEdits({});
  }, [key, clearPrefix, setEdits]);
  const hold = useCallback(() => holdStoredDraft(key, clearPrefix), [key, clearPrefix]);
  const save: Draft<T>['save'] = (mutation, variables, { onSuccess, onError, also = [] } = {}) => {
    const drafts = [{ reset, hold }, ...also];
    const putBack = drafts.map((d) => d.hold());
    mutation
      .mutateAsync(variables, {
        onSuccess: (result) => {
          drafts.forEach((d) => d.reset());
          onSuccess?.(result);
        },
        onError: () => onError?.(),
      })
      // On the promise: TanStack skips the callbacks once the mask is gone. The mutation itself shows the error.
      .catch(() => putBack.forEach((restore) => restore()));
  };
  return { values, set, changed, dirty: Object.keys(changed).length > 0, reset, hold, save };
}
