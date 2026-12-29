// ═══════════════════════════════════════════════════════════
// AUTH CONTEXT — React provider wrapping AuthService
// ═══════════════════════════════════════════════════════════

import { authDestinationFromSearch, loginPath } from "@/lib/auth-destination";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { authService, type SignupResult } from "@/services/auth";
import { mapFirebaseError } from "@/lib/auth-error-map";
import type { User } from "@/services/types";

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  signUp: (email: string, password: string, fullName: string) => Promise<SignupResult>;
  signIn: (email: string, password: string, twoFactorCode?: string) => Promise<void>;
  signInWithGoogle: () => Promise<void>;
  signInWithApple: () => Promise<void>;
  signOut: () => Promise<void>;
  resetPassword: (email: string) => Promise<void>;
  updatePassword: (current: string, newPw: string) => Promise<void>;
  sendEmailVerification: () => Promise<void>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const AUTH_PAGES = ["/login", "/signup"];

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const navigate = useNavigate();
  const location = useLocation();

  // Handle redirect results from signInWithRedirect (Safari)
  useEffect(() => {
    let cancelled = false;
    authService.handleRedirectResult().then((redirectUser) => {
      if (!cancelled && redirectUser) {
        setUser(redirectUser);
        navigate(authDestinationFromSearch(window.location.search) || (import.meta.env.DEV && import.meta.env.VITE_FYNX_TRADE_DEV === "true" ? "/trade" : "/dashboard"), { replace: true });
      }
    }).catch((error) => {
      const next = authDestinationFromSearch(window.location.search);
      if (!cancelled) navigate(next ? loginPath(next) : "/login", { replace: true, state: { message: mapFirebaseError(error) } });
    });
    return () => { cancelled = true; };
  }, [navigate]);

  useEffect(() => {
    const unsubscribe = authService.onAuthStateChange((u) => {
      setUser(u);
      setLoading(false);
    });
    return unsubscribe;
  }, []);

  // Redirect authenticated users away from auth pages
  useEffect(() => {
    if (!loading && user) {
      const path = location.pathname;
      if (AUTH_PAGES.includes(path)) {
        navigate(authDestinationFromSearch(window.location.search) || (import.meta.env.DEV && import.meta.env.VITE_FYNX_TRADE_DEV === "true" ? "/trade" : "/dashboard"), { replace: true });
      }
    }
  }, [loading, user, location.pathname, location.search, navigate]);

  const signUp = async (email: string, password: string, fullName: string) => {
    return authService.signUp(email, password, fullName);
  };

  const signIn = async (email: string, password: string, twoFactorCode?: string) => {
    const signedIn = await authService.signIn(email, password, twoFactorCode);
    setUser(signedIn);
  };

  const signInWithGoogle = async () => {
    const signedIn = await authService.signInWithGoogle();
    if (signedIn?.userId) setUser(signedIn);
  };

  const signInWithApple = async () => {
    const signedIn = await authService.signInWithApple();
    if (signedIn?.userId) setUser(signedIn);
  };

  const signOut = async () => {
    await authService.signOut();
  };

  const resetPassword = async (email: string) => {
    await authService.resetPassword(email);
  };

  const updatePassword = async (current: string, newPw: string) => {
    await authService.updatePassword(current, newPw);
  };

  const sendEmailVerification = async () => {
    await authService.sendEmailVerification();
  };

  const refreshUser = async () => {
    const refreshed = await authService.refreshCurrentUser();
    if (refreshed) setUser(refreshed);
  };

  return (
    <AuthContext.Provider value={{ user, loading, signUp, signIn, signInWithGoogle, signInWithApple, signOut, resetPassword, updatePassword, sendEmailVerification, refreshUser }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
