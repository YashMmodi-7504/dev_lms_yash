import { createContext, useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { AuthUser, LoginRequest } from "@/types/auth";
import { authApi } from "@/api/auth";
import { authEvents, AUTH_EVENT_FORCE_PASSWORD_CHANGE, AUTH_EVENT_UNAUTHORIZED } from "@/api/client";
import { tokenStorage } from "./storage";

export interface AuthContextValue {
  user: AuthUser | null;
  isAuthenticated: boolean;
  login: (body: LoginRequest) => Promise<AuthUser>;
  logout: () => void;
  /** Call after a successful change-password to unblock navigation. */
  markPasswordChanged: (user?: AuthUser) => void;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [user, setUser] = useState<AuthUser | null>(() => (tokenStorage.getToken() ? tokenStorage.getUser() : null));

  const logout = useCallback(() => {
    tokenStorage.clear();
    queryClient.clear();
    setUser(null);
  }, [queryClient]);

  const login = useCallback(async (body: LoginRequest) => {
    const res = await authApi.login(body);
    tokenStorage.save(res.token, res.user);
    setUser(res.user);
    return res.user;
  }, []);

  const markPasswordChanged = useCallback((updated?: AuthUser) => {
    setUser((prev) => {
      if (!prev) return prev;
      const next = { ...prev, ...updated, is_first_login: false };
      tokenStorage.saveUser(next);
      return next;
    });
  }, []);

  // React to signals raised by the API client interceptor.
  useEffect(() => {
    const onUnauthorized = () => logout();
    const onForceChange = () =>
      setUser((prev) => {
        if (!prev || prev.is_first_login) return prev;
        const next = { ...prev, is_first_login: true };
        tokenStorage.saveUser(next);
        return next;
      });
    authEvents.addEventListener(AUTH_EVENT_UNAUTHORIZED, onUnauthorized);
    authEvents.addEventListener(AUTH_EVENT_FORCE_PASSWORD_CHANGE, onForceChange);
    return () => {
      authEvents.removeEventListener(AUTH_EVENT_UNAUTHORIZED, onUnauthorized);
      authEvents.removeEventListener(AUTH_EVENT_FORCE_PASSWORD_CHANGE, onForceChange);
    };
  }, [logout]);

  const value = useMemo(
    () => ({ user, isAuthenticated: !!user, login, logout, markPasswordChanged }),
    [user, login, logout, markPasswordChanged],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
