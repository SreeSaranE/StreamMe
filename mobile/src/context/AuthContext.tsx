import type { Session } from '@supabase/supabase-js';
import * as Linking from 'expo-linking';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { signOutMobile } from '@/lib/api';
import { completeAuthFromUrl, signInWithGoogle as runGoogleOAuth } from '@/lib/auth';
import { registerSupabaseAppStateListener, supabase } from '@/lib/supabase';

interface AuthContextValue {
  session: Session | null | undefined;
  signingIn: boolean;
  authError: string;
  signInWithGoogle: () => Promise<void>;
  signOut: () => Promise<void>;
  clearAuthError: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState('');

  useEffect(() => {
    registerSupabaseAppStateListener();
    let active = true;

    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (active) setSession(data.session ?? null);
      })
      .catch(() => {
        if (active) setSession(null);
      });

    const { data } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession ?? null);
    });

    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    let active = true;

    const handleIncomingUrl = async (url: string | null) => {
      if (!url) return;
      try {
        const handled = await completeAuthFromUrl(url);
        if (handled && active) {
          setAuthError('');
        }
      } catch (e) {
        if (active) {
          setAuthError(e instanceof Error ? e.message : 'Sign-in failed.');
        }
      }
    };

    Linking.getInitialURL()
      .then((url) => handleIncomingUrl(url))
      .catch(() => {});

    const sub = Linking.addEventListener('url', ({ url }) => {
      void handleIncomingUrl(url);
    });

    return () => {
      active = false;
      sub.remove();
    };
  }, []);

  const signInWithGoogle = useCallback(async () => {
    setSigningIn(true);
    setAuthError('');
    try {
      await runGoogleOAuth();
    } catch (e) {
      setAuthError(e instanceof Error ? e.message : 'Sign-in failed.');
    } finally {
      setSigningIn(false);
    }
  }, []);

  const signOut = useCallback(async () => {
    setAuthError('');
    await signOutMobile();
    setSession(null);
  }, []);

  const clearAuthError = useCallback(() => setAuthError(''), []);

  const value = useMemo<AuthContextValue>(
    () => ({ session, signingIn, authError, signInWithGoogle, signOut, clearAuthError }),
    [session, signingIn, authError, signInWithGoogle, signOut, clearAuthError],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
