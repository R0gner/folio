import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { keepFileInTab, storedFiles, storeFile, takeFileFromAddress, withFile } from './newTabFile';

const storage = () => {
  const data = new Map<string, string>();
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  };
};

describe('the file of a new tab', () => {
  const replaceState = vi.fn();
  const at = (href: string) => vi.stubGlobal('window', { location: { href }, history: { state: null, replaceState } });
  beforeEach(() => {
    replaceState.mockClear();
    vi.stubGlobal('localStorage', storage());
    vi.stubGlobal('sessionStorage', storage());
    at('https://folio.example/app/holdings');
  });
  afterEach(() => vi.unstubAllGlobals());

  it('is named in the link, beside what the link already says', () => {
    expect(withFile('/app/securities/a?tab=dividends', 'zweite')).toBe('https://folio.example/app/securities/a?tab=dividends&file=zweite');
    expect(withFile('/app/securities/a', null)).toBe('/app/securities/a');
  });

  it('comes from the address, which is clean afterwards, before the last choice of any tab', () => {
    storeFile('erste');
    at('https://folio.example/app/securities/a?file=zweite&tab=dividends');
    takeFileFromAddress();
    expect(String(replaceState.mock.calls[0][2])).toBe('https://folio.example/app/securities/a?tab=dividends');
    expect(storedFiles()).toEqual(['zweite', 'erste']);
  });

  it('leaves an address without a file alone', () => {
    takeFileFromAddress();
    expect(replaceState).not.toHaveBeenCalled();
    expect(storedFiles()).toEqual([]);
  });

  it('stays when another tab chooses a different one, but gives way to a choice in this tab', () => {
    localStorage.setItem('folio.fileId', 'erste');
    keepFileInTab('erste');
    localStorage.setItem('folio.fileId', 'zweite');
    expect(storedFiles()[0]).toBe('erste');
    storeFile('dritte');
    keepFileInTab('vierte');
    expect(storedFiles()).toEqual(['dritte', 'dritte']);
  });
});
