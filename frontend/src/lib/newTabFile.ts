/**
 * Which portfolio file a tab shows. The last choice of any tab is the default for new tabs (localStorage). A tab
 * opened from a link has to show the file the link was in, so the link names it (`?file=`) while it is opened.
 */
const STORAGE_KEY = 'folio.fileId';
const PARAM = 'file';

/** The file a link opened from this tab belongs to; null while there is only one to choose from. */
let linkedFile: string | null = null;

export function setLinkedFile(id: string | null): void {
  linkedFile = id;
}

/** `url` with this tab's file, to be opened in a new tab. */
export function withFile(url: string, file: string | null = linkedFile): string {
  if (!file) return url;
  const parsed = new URL(url, window.location.href);
  parsed.searchParams.set(PARAM, file);
  return parsed.href;
}

/** Before the app starts: takes the file out of the address and keeps it for this tab, also over a reload. */
export function takeFileFromAddress(): void {
  const url = new URL(window.location.href);
  const file = url.searchParams.get(PARAM);
  if (file === null) return;
  url.searchParams.delete(PARAM);
  window.history.replaceState(window.history.state, '', url);
  try {
    if (file) sessionStorage.setItem(STORAGE_KEY, file);
  } catch {
    // ignore
  }
}

/** This tab's own file first, then the last choice of any tab. */
export function storedFiles(): string[] {
  try {
    return [sessionStorage.getItem(STORAGE_KEY), localStorage.getItem(STORAGE_KEY)].filter((id) => id !== null);
  } catch {
    return [];
  }
}

/**
 * What a tab without a choice of its own started with is its choice from then on: a reload must not follow another tab.
 */
export function keepFileInTab(id: string): void {
  try {
    if (sessionStorage.getItem(STORAGE_KEY) === null) sessionStorage.setItem(STORAGE_KEY, id);
  } catch {
    // ignore
  }
}

export function storeFile(id: string | null): void {
  try {
    for (const storage of [sessionStorage, localStorage]) {
      if (id) storage.setItem(STORAGE_KEY, id);
      else storage.removeItem(STORAGE_KEY);
    }
  } catch {
    // ignore
  }
}

/**
 * Names the file in the address of a link of the app right before the browser may open it elsewhere: modifier keys,
 * the middle button, or the context menu (also a long press). A plain click never reads that address: React Router
 * goes to the link's `to`, in this tab and without a reload.
 */
function nameFileInLink(e: Event): void {
  const link = e.target instanceof Element ? e.target.closest('a') : null;
  if (!link || !linkedFile || link.origin !== window.location.origin || link.hasAttribute('download')) return;
  if (link.target || link.getAttribute('href')?.startsWith('#')) return;
  link.href = withFile(link.href);
}

/** For all links of the app at once. */
export function nameFileInLinks(): void {
  const listen = (type: 'mousedown' | 'click' | 'contextmenu', applies: (e: MouseEvent) => boolean) =>
    document.addEventListener(type, (e) => applies(e) && nameFileInLink(e), true);
  listen('mousedown', (e) => e.button === 1);
  listen('click', (e) => e.ctrlKey || e.metaKey || e.shiftKey);
  listen('contextmenu', () => true);
}
