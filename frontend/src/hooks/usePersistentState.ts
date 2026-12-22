import { useEffect, useState, type Dispatch, type SetStateAction } from 'react';

type StorageKind = 'session' | 'local' | 'memory';

export interface PersistentStateOptions {
  /**
   * `session` (default) for filters/sort that reset with the tab; `local` for lasting preferences; `memory` for
   * state that survives navigation but starts over on a reload.
   */
  storage?: StorageKind;
  /** Rejects stale or foreign stored values; the fallback is used instead. */
  isValid?: (value: unknown) => boolean;
  /** Removes the stored entry instead of writing this value (e.g. an empty draft). */
  removeWhen?: (value: unknown) => boolean;
}

const memoryEntries = new Map<string, string>();
const memoryStorage: Storage = {
  get length() {
    return memoryEntries.size;
  },
  key: (index) => [...memoryEntries.keys()][index] ?? null,
  getItem: (key) => memoryEntries.get(key) ?? null,
  setItem: (key, value) => void memoryEntries.set(key, value),
  removeItem: (key) => void memoryEntries.delete(key),
  clear: () => memoryEntries.clear(),
};

function storageFor(kind: StorageKind): Storage | null {
  if (kind === 'memory') return memoryStorage;
  try {
    return kind === 'local' ? window.localStorage : window.sessionStorage;
  } catch {
    return null;
  }
}

function read<T>(key: string | null, fallback: T, opts: PersistentStateOptions): T {
  if (key === null) return fallback;
  try {
    const raw = storageFor(opts.storage ?? 'session')?.getItem(key);
    if (raw === null || raw === undefined) return fallback;
    const parsed: unknown = JSON.parse(raw);
    return opts.isValid && !opts.isValid(parsed) ? fallback : (parsed as T);
  } catch {
    return fallback;
  }
}

/**
 * Imperative access for state whose key changes at runtime (e.g. per taxonomy). Same storage and
 * validation as `usePersistentState`; `undefined` removes the entry.
 */
export const persistentStore = {
  read<T>(key: string, fallback: T, opts: PersistentStateOptions = {}): T {
    return read(key, fallback, opts);
  },
  write(key: string, value: unknown, opts: Pick<PersistentStateOptions, 'storage'> = {}): void {
    try {
      const store = storageFor(opts.storage ?? 'session');
      if (value === undefined) store?.removeItem(key);
      else store?.setItem(key, JSON.stringify(value));
    } catch {
      // quota or privacy mode
    }
  },
  /** Removes every entry whose key starts with `prefix` (e.g. a draft kept per locale). */
  removePrefix(prefix: string, opts: Pick<PersistentStateOptions, 'storage'> = {}): void {
    try {
      const store = storageFor(opts.storage ?? 'session');
      if (!store) return;
      const keys: string[] = [];
      for (let i = 0; i < store.length; i += 1) {
        const key = store.key(i);
        if (key?.startsWith(prefix)) keys.push(key);
      }
      for (const key of keys) store.removeItem(key);
    } catch {
      // quota or privacy mode
    }
  },
};

/**
 * `useState` that survives navigation (memory), a reload (session) or the tab (local). The one way pages keep
 * filter, sort and view state; never touch `sessionStorage`/`localStorage` in a page.
 * A `null` key keeps the state in memory only (for reusable hooks with optional persistence).
 */
export function usePersistentState<T>(
  key: string | null,
  fallback: T,
  opts: PersistentStateOptions = {},
): [T, Dispatch<SetStateAction<T>>] {
  const [value, setValue] = useState<T>(() => read(key, fallback, opts));
  const storage = opts.storage ?? 'session';

  useEffect(() => {
    if (key === null) return;
    try {
      if (opts.removeWhen?.(value)) storageFor(storage)?.removeItem(key);
      else storageFor(storage)?.setItem(key, JSON.stringify(value));
    } catch {
      // quota or privacy mode: state still works for this session
    }
    // removeWhen is a pure predicate; re-running on its identity is not needed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, storage, value]);

  return [value, setValue];
}

/** Validator for string unions, e.g. `isOneOf(['list', 'donut'])`. */
export function isOneOf<T extends string>(values: readonly T[]): (value: unknown) => boolean {
  return (value) => typeof value === 'string' && (values as readonly string[]).includes(value);
}

export const isBoolean = (value: unknown): boolean => typeof value === 'boolean';

export const isString = (value: unknown): boolean => typeof value === 'string';
