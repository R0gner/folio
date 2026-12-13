import { createContext, useContext } from 'react';

export interface AuthContextValue {
  authMode: 'none' | 'password';
  authenticated: boolean;
  isChecking: boolean;
  proxyAuthExpired: boolean;
  /** The password session ended while the app was open (expired or revoked), not a fresh visit or logout. */
  sessionExpired: boolean;
  login: (password: string) => Promise<void>;
  logout: () => Promise<void>;
  retryExternalAuth: () => void;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
