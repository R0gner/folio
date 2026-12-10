import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api, setUnauthorizedHandler } from '@/api/client';

interface AuthContextValue {
  authMode: 'none' | 'password';
  authenticated: boolean;
  isChecking: boolean;
  login: (password: string) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [authMode, setAuthMode] = useState<'none' | 'password'>('none');
  const [authenticated, setAuthenticated] = useState<boolean>(true);
  const [isChecking, setIsChecking] = useState<boolean>(true);

  const checkStatus = useCallback(async () => {
    try {
      const status = await api.getAuthStatus();
      setAuthMode(status.authMode);
      setAuthenticated(status.authenticated);
    } catch {
      // If auth status fails with network error, keep checking cleanly
      setAuthenticated(true);
    } finally {
      setIsChecking(false);
    }
  }, []);

  useEffect(() => {
    void checkStatus();
  }, [checkStatus]);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setAuthMode('password');
      setAuthenticated(false);
    });
    return () => setUnauthorizedHandler(null);
  }, []);

  const login = useCallback(
    async (password: string) => {
      const res = await api.login(password);
      setAuthenticated(res.authenticated);
      if (res.authenticated) {
        await queryClient.invalidateQueries();
      }
    },
    [queryClient],
  );

  const logout = useCallback(async () => {
    await api.logout();
    setAuthenticated(false);
    queryClient.clear();
  }, [queryClient]);

  return (
    <AuthContext.Provider value={{ authMode, authenticated, isChecking, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
