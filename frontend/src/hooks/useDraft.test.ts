import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearStoredDraft, holdStoredDraft, resolveDraft, sameValue } from './useDraft';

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
    sessionStorage.setItem(`${base}en.base`, JSON.stringify({ weight: '11' }));
    sessionStorage.setItem(other, JSON.stringify({ weight: '5' }));
    sessionStorage.setItem(sibling, JSON.stringify({ weight: '7' }));

    clearStoredDraft(`${base}en`, base);

    expect(sessionStorage.getItem(`${base}de`)).toBeNull();
    expect(sessionStorage.getItem(`${base}en`)).toBeNull();
    expect(sessionStorage.getItem(`${base}en.base`)).toBeNull();
    expect(sessionStorage.getItem(other)).not.toBeNull();
    expect(sessionStorage.getItem(sibling)).not.toBeNull();
  });
});

describe('holdStoredDraft', () => {
  const key = 'folio.draft.sample.tx.en.new';
  const setup = () => {
    const sessionStorage = memoryStorage();
    vi.stubGlobal('window', { sessionStorage, localStorage: memoryStorage() });
    sessionStorage.setItem(key, JSON.stringify({ note: 'saving' }));
    sessionStorage.setItem(`${key}.base`, JSON.stringify({ note: 'before' }));
    return sessionStorage;
  };

  it('keeps the draft of a running save out of a mask opened meanwhile and puts it back when the save fails', () => {
    const sessionStorage = setup();
    const putBack = holdStoredDraft(key);
    expect(sessionStorage.getItem(key)).toBeNull();
    expect(sessionStorage.getItem(`${key}.base`)).toBeNull();
    putBack();
    expect(sessionStorage.getItem(key)).toBe(JSON.stringify({ note: 'saving' }));
    expect(sessionStorage.getItem(`${key}.base`)).toBe(JSON.stringify({ note: 'before' }));
  });

  it('never covers a newer draft', () => {
    const sessionStorage = setup();
    const putBack = holdStoredDraft(key);
    sessionStorage.setItem(key, JSON.stringify({ note: 'next' }));
    putBack();
    expect(sessionStorage.getItem(key)).toBe(JSON.stringify({ note: 'next' }));
  });
});

describe('resolveDraft', () => {
  const stored = { name: 'Broker', note: 'old' };

  it('finds the edited fields that were changed elsewhere since the edit began', () => {
    const now = { name: 'Broker', note: 'theirs' };
    expect(resolveDraft({ note: 'mine' }, { note: 'old' }, now)).toEqual({
      values: { name: 'Broker', note: 'mine' },
      changed: { note: 'mine' },
      conflicts: ['note'],
    });
  });

  it('is no conflict when another field changed, both typed the same, or nothing changed', () => {
    expect(resolveDraft({ note: 'mine' }, { note: 'old' }, { name: 'theirs', note: 'old' }).conflicts).toEqual([]);
    expect(resolveDraft({ note: 'same' }, { note: 'old' }, { name: 'Broker', note: 'same' })).toMatchObject({ changed: {}, conflicts: [] });
    expect(resolveDraft({ note: 'mine' }, { note: 'old' }, stored).conflicts).toEqual([]);
  });

  it('does not write an old value back that was typed again before the change elsewhere', () => {
    expect(resolveDraft({ note: 'old' }, { note: 'old' }, { name: 'Broker', note: 'theirs' })).toEqual({
      values: { name: 'Broker', note: 'theirs' },
      changed: {},
      conflicts: [],
    });
  });

  it('keeps a draft without remembered values (written by an older version)', () => {
    expect(resolveDraft({ note: 'mine' }, {}, stored)).toMatchObject({ changed: { note: 'mine' }, conflicts: [] });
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
