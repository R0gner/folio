import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearStoredDraft, sameValue } from './useDraft';

function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key) => data.get(key) ?? null,
    key: (index) => [...data.keys()][index] ?? null,
    removeItem: (key) => {
      data.delete(key);
    },
    setItem: (key, value) => {
      data.set(key, String(value));
    },
  } as Storage;
}

afterEach(() => vi.unstubAllGlobals());

describe('clearStoredDraft', () => {
  it('clears the draft in every locale and leaves other categories alone', () => {
    const sessionStorage = memoryStorage();
    vi.stubGlobal('window', { sessionStorage, localStorage: memoryStorage() });
    const base = 'folio.draft.sample.category.tax.cat.';
    const other = 'folio.draft.sample.category.tax.other.en';
    const sibling = 'folio.draft.sample.category.tax.cat2.en';
    sessionStorage.setItem(`${base}de`, JSON.stringify({ weight: '22' }));
    sessionStorage.setItem(`${base}en`, JSON.stringify({ weight: '33' }));
    sessionStorage.setItem(other, JSON.stringify({ weight: '5' }));
    sessionStorage.setItem(sibling, JSON.stringify({ weight: '7' }));

    clearStoredDraft(`${base}en`, base);

    expect(sessionStorage.getItem(`${base}de`)).toBeNull();
    expect(sessionStorage.getItem(`${base}en`)).toBeNull();
    expect(sessionStorage.getItem(other)).not.toBeNull();
    expect(sessionStorage.getItem(sibling)).not.toBeNull();
  });
});

describe('sameValue', () => {
  it('compares lists and objects by content, so an undone change leaves nothing to save', () => {
    expect(sameValue([{ id: 'a' }, { id: 'b' }], [{ id: 'a' }, { id: 'b' }])).toBe(true);
    expect(sameValue([{ id: 'b' }, { id: 'a' }], [{ id: 'a' }, { id: 'b' }])).toBe(false);
    expect(sameValue('1', 1)).toBe(false);
    expect(sameValue(null, [])).toBe(false);
  });
});
