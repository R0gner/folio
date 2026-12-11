import { useCallback, useEffect, useState } from 'react';
import { IS_DEMO_MODE } from '@/api/client';

export interface BeforeInstallPromptEvent extends Event {
  readonly platforms?: string[];
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
  prompt(): Promise<void>;
}

let deferredPrompt: BeforeInstallPromptEvent | null = null;
let appInstalled = false;
const listeners = new Set<() => void>();

function notify() {
  for (const listener of listeners) {
    listener();
  }
}

function detectStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = navigator as Navigator & { standalone?: boolean };
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    window.matchMedia('(display-mode: window-controls-overlay)').matches ||
    Boolean(nav.standalone)
  );
}

function detectIosSafari(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const isIosDevice =
    /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (!isIosDevice) return false;
  const isOtherIosBrowser = /CriOS|FxiOS|EdgiOS|OPiOS/.test(ua);
  return !isOtherIosBrowser && /Safari/.test(ua);
}

// Register module-level listeners immediately on load so early browser events are never missed.
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (event: Event) => {
    event.preventDefault();
    deferredPrompt = event as BeforeInstallPromptEvent;
    appInstalled = false;
    notify();
  });

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    appInstalled = true;
    notify();
  });
}

export interface PwaInstallState {
  canInstall: boolean;
  isIosFallback: boolean;
  promptInstall: () => Promise<void>;
}

export function usePwaInstall(): PwaInstallState {
  const [, setTick] = useState(0);
  const [isStandalone, setIsStandalone] = useState<boolean>(detectStandalone);

  useEffect(() => {
    const onChange = () => setTick((n) => n + 1);
    listeners.add(onChange);

    const standaloneMq = window.matchMedia('(display-mode: standalone)');
    const wcoMq = window.matchMedia('(display-mode: window-controls-overlay)');
    const onDisplayModeChange = () => setIsStandalone(detectStandalone());

    standaloneMq.addEventListener('change', onDisplayModeChange);
    wcoMq.addEventListener('change', onDisplayModeChange);

    return () => {
      listeners.delete(onChange);
      standaloneMq.removeEventListener('change', onDisplayModeChange);
      wcoMq.removeEventListener('change', onDisplayModeChange);
    };
  }, []);

  const promptInstall = useCallback(async () => {
    const evt = deferredPrompt;
    if (!evt) return;
    deferredPrompt = null;
    notify();
    try {
      await evt.prompt();
      const choice = await evt.userChoice;
      if (choice.outcome === 'accepted') {
        appInstalled = true;
        notify();
      }
    } catch {
      // ignore cancelled/unsupported prompt errors
    }
  }, []);

  const isIosFallback = !deferredPrompt && !isStandalone && !appInstalled && detectIosSafari();
  const canInstall =
    !IS_DEMO_MODE && !isStandalone && !appInstalled && (deferredPrompt !== null || isIosFallback);

  return { canInstall, isIosFallback, promptInstall };
}
