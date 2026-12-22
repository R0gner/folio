import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import '@/i18n';
import '@/index.css';
import { App } from '@/App';
import { nameFileInLinks, takeFileFromAddress } from '@/lib/newTabFile';

takeFileFromAddress();
nameFileInLinks();

if (typeof window !== 'undefined' && 'scrollRestoration' in window.history) {
  window.history.scrollRestoration = 'manual';
}

if (typeof window !== 'undefined' && 'caches' in window) {
  void window.caches.delete('folio-html-nav').catch(() => {});
}

// Seamless PWA auto-update: check for updates when returning to foreground
// and auto-reload once when a new service worker takes control.
if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  let reloading = false;
  const hadController = Boolean(navigator.serviceWorker.controller);

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hadController && !reloading) {
      reloading = true;
      window.location.reload();
    }
  });

  registerSW({
    immediate: true,
    onRegisteredSW(_swUrl, registration) {
      if (!registration) return;
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
          void registration.update();
        }
      });
    },
  });
}

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('Root element #root not found');
}

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
