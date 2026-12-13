import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api, ApiError, setUnauthorizedHandler, type UnauthorizedReason } from '@/api/client';
import { AuthContext } from '@/hooks/useAuth';

const PROXY_RELOAD_STORAGE_KEY = 'folio.proxyAuthReloadTs';
const PROXY_RELOAD_COOLDOWN_MS = 15_000;

function readReloadTimestamp(): number | null {
  try {
    const raw = sessionStorage.getItem(PROXY_RELOAD_STORAGE_KEY);
    if (!raw) return null;
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function writeReloadTimestamp(ts: number): void {
  try {
    sessionStorage.setItem(PROXY_RELOAD_STORAGE_KEY, String(ts));
  } catch {
    // ignore storage errors
  }
}

function clearReloadTimestamp(): void {
  try {
    sessionStorage.removeItem(PROXY_RELOAD_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [authMode, setAuthMode] = useState<'none' | 'password' | 'token'>('none');
  const [authenticated, setAuthenticated] = useState<boolean>(true);
  const [isChecking, setIsChecking] = useState<boolean>(true);
  const [proxyAuthExpired, setProxyAuthExpired] = useState<boolean>(false);
  const [sessionExpired, setSessionExpired] = useState<boolean>(false);
  const proxyReloadTriggeredRef = useRef<boolean>(false);
  const signedInRef = useRef<boolean>(false);

  const handleUnauthorized = useCallback((reason: UnauthorizedReason) => {
    if (reason === 'folio') {
      if (signedInRef.current) setSessionExpired(true);
      signedInRef.current = false;
      setAuthMode((mode) => (mode === 'token' ? mode : 'password'));
      setAuthenticated(false);
      setProxyAuthExpired(false);
      return;
    }

    if (proxyReloadTriggeredRef.current) {
      return;
    }

    const lastReload = readReloadTimestamp();
    const now = Date.now();
    if (lastReload === null || now - lastReload >= PROXY_RELOAD_COOLDOWN_MS) {
      writeReloadTimestamp(now);
      proxyReloadTriggeredRef.current = true;
      window.location.reload();
      return;
    }

    setProxyAuthExpired(true);
    setAuthenticated(false);
    setIsChecking(false);
  }, []);

  const checkStatus = useCallback(async () => {
    try {
      const status = await api.getAuthStatus();
      // The reload cooldown is not cleared here: a proxy that lets /auth/status through but answers
      // 401 for data would otherwise reload the page endlessly. It runs out on its own.
      signedInRef.current = status.authMode === 'password' && status.authenticated;
      setProxyAuthExpired(false);
      setAuthMode(status.authMode);
      setAuthenticated(status.authenticated);
      setIsChecking(false);
    } catch (err) {
      if (proxyReloadTriggeredRef.current) {
        // Top-level reload in flight; keep checking state so nothing flashes
        return;
      }
      if (err instanceof ApiError && err.status === 401) {
        setIsChecking(false);
        return;
      }
      // Network error fallback: keep app usable
      setAuthenticated(true);
      setIsChecking(false);
    }
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(handleUnauthorized);
    void checkStatus();
    return () => setUnauthorizedHandler(null);
  }, [handleUnauthorized, checkStatus]);

  const login = useCallback(
    async (password: string) => {
      const res = await api.login(password);
      setAuthenticated(res.authenticated);
      if (res.authenticated) {
        signedInRef.current = true;
        setSessionExpired(false);
        await queryClient.invalidateQueries();
      }
    },
    [queryClient],
  );

  const logout = useCallback(async () => {
    await api.logout();
    signedInRef.current = false;
    setSessionExpired(false);
    setAuthenticated(false);
    queryClient.clear();
  }, [queryClient]);

  const retryExternalAuth = useCallback(() => {
    clearReloadTimestamp();
    proxyReloadTriggeredRef.current = true;
    window.location.reload();
  }, []);

  return (
    <AuthContext.Provider
      value={{
        authMode,
        authenticated,
        isChecking,
        proxyAuthExpired,
        sessionExpired,
        login,
        logout,
        retryExternalAuth,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

