/**
 * Hand-off of files that reach Folio from the OS instead of the file picker:
 * - Android Web Share Target: the service worker (public/share-target-sw.js) parks them in IndexedDB
 *   and redirects to `?shared=<status>`.
 * - Desktop File Handling API: Chromium delivers them through `window.launchQueue`.
 */

const SHARE_DB = 'folio-share-target';
const SHARE_STORE = 'pending';

export type SharedStatus = 'ok' | 'empty' | 'error';

/** Reads `?shared=` once; returns null when the page was not opened from the share sheet. */
export function readSharedStatus(search: string): SharedStatus | null {
  const value = new URLSearchParams(search).get('shared');
  if (value === null) return null;
  if (value === 'empty' || value === 'error') return value;
  return 'ok';
}

function openShareDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(SHARE_DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(SHARE_STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB unavailable'));
  });
}

/** Returns and removes the files the service worker received from the share sheet. */
export async function consumeSharedFiles(): Promise<File[]> {
  if (typeof indexedDB === 'undefined') return [];
  const db = await openShareDb();
  try {
    return await new Promise<File[]>((resolve, reject) => {
      const tx = db.transaction(SHARE_STORE, 'readwrite');
      const store = tx.objectStore(SHARE_STORE);
      const getReq = store.get('latest');
      let files: File[] = [];
      getReq.onsuccess = () => {
        const record = getReq.result as { files?: File[] } | undefined;
        files = record?.files ?? [];
        store.delete('latest');
      };
      tx.oncomplete = () => resolve(files);
      tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
    });
  } finally {
    db.close();
  }
}

interface LaunchParams {
  files: ReadonlyArray<{ getFile(): Promise<File> }>;
}
interface LaunchQueue {
  setConsumer(consumer: (params: LaunchParams) => void): void;
}

type LaunchListener = (files: File[]) => void;
let pendingLaunchFiles: File[] = [];
let launchListener: LaunchListener | null = null;

// Register at module load: Chromium only enqueues launch params until the first consumer is set,
// and the app shell mounts later than that.
if (typeof window !== 'undefined' && 'launchQueue' in window) {
  (window as unknown as { launchQueue: LaunchQueue }).launchQueue.setConsumer((params) => {
    if (params.files.length === 0) return;
    void Promise.all(params.files.map((handle) => handle.getFile())).then((files) => {
      if (launchListener) launchListener(files);
      else pendingLaunchFiles = files;
    });
  });
}

/** Subscribes to files opened with "Open with -> Folio" (desktop). Returns an unsubscribe function. */
export function onLaunchedFiles(listener: LaunchListener): () => void {
  launchListener = listener;
  if (pendingLaunchFiles.length > 0) {
    const files = pendingLaunchFiles;
    pendingLaunchFiles = [];
    listener(files);
  }
  return () => {
    if (launchListener === listener) launchListener = null;
  };
}

const PDF_MIME = new Set(['application/pdf', 'application/x-pdf']);
const CSV_MIME = new Set([
  'text/csv',
  'text/comma-separated-values',
  'application/csv',
  'text/x-csv',
  'application/vnd.ms-excel',
]);

export type ImportFileKind = 'pdf' | 'csv';

/** Classifies by extension, falling back to MIME type (Android shares often drop the extension). */
export function detectImportKind(file: File): ImportFileKind | null {
  const name = file.name.toLowerCase();
  if (name.endsWith('.pdf')) return 'pdf';
  if (name.endsWith('.csv')) return 'csv';
  const type = file.type.toLowerCase().split(';')[0].trim();
  if (PDF_MIME.has(type)) return 'pdf';
  if (CSV_MIME.has(type)) return 'csv';
  return null;
}

/** Ensures the upload carries the extension the backend importers expect. */
export function withImportExtension(file: File, kind: ImportFileKind): File {
  const ext = `.${kind}`;
  if (file.name.toLowerCase().endsWith(ext)) return file;
  const base = file.name.trim() || 'shared';
  return new File([file], `${base}${ext}`, { type: file.type, lastModified: file.lastModified });
}

/**
 * Adds picked files to the listed ones. A file that is already there takes the place of the old one, so a repaired
 * file counts at once: same name and size, for a CSV the name alone. PDFs of one name but another size are two
 * documents, banks reuse names like `statement.pdf`.
 */
export function addImportFiles(listed: File[], picked: File[]): File[] {
  const files = [...listed];
  for (const file of picked) {
    const isCsv = detectImportKind(file) === 'csv';
    const at = files.findIndex((f) => f.name === file.name && (isCsv || f.size === file.size));
    if (at === -1) files.push(file);
    else files[at] = file;
  }
  return files;
}
