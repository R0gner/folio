/* Folio Web Share Target handler, pulled into the Workbox service worker via importScripts.
 *
 * Only intercepts POST <scope>share-target (Android "Share -> Folio"). Every GET navigation still
 * goes straight to the network, so reverse-proxy forward-auth redirects (Authelia) keep working.
 * Shared files are parked in IndexedDB and the app picks them up after the 303 redirect, which
 * also survives a detour through the login page.
 */
const FOLIO_SHARE_DB = 'folio-share-target';
const FOLIO_SHARE_STORE = 'pending';

function folioOpenShareDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(FOLIO_SHARE_DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(FOLIO_SHARE_STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function folioStoreSharedFiles(files) {
  const db = await folioOpenShareDb();
  try {
    await new Promise((resolve, reject) => {
      const tx = db.transaction(FOLIO_SHARE_STORE, 'readwrite');
      tx.objectStore(FOLIO_SHARE_STORE).put({ files, sharedAt: Date.now() }, 'latest');
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'POST') return;
  const shareUrl = new URL('share-target', self.registration.scope);
  if (new URL(request.url).pathname !== shareUrl.pathname) return;

  event.respondWith(
    (async () => {
      let status = '1';
      try {
        const formData = await request.formData();
        const files = formData.getAll('files').filter((f) => typeof f !== 'string');
        if (files.length === 0) {
          status = 'empty';
        } else {
          await folioStoreSharedFiles(files);
        }
      } catch (err) {
        console.error('[folio] share target failed', err);
        status = 'error';
      }
      return Response.redirect(new URL(`./?shared=${status}`, self.registration.scope).href, 303);
    })(),
  );
});
