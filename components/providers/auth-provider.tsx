'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { usePathname, useRouter } from 'next/navigation';
import {
  createSupabaseBrowserClient,
  isSupabaseConfigured,
} from '@/lib/supabase/client';
import type { AuthContextUser } from '@/lib/auth/rbac';

interface AuthContextValue {
  user: AuthContextUser | null;
  loading: boolean;
  error: string | null;
  refreshUser: () => Promise<AuthContextUser | null>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>({
  user: null,
  loading: true,
  error: null,
  refreshUser: async () => null,
  signOut: async () => {},
});

const PUBLIC_PATHS = ['/login', '/forgot-password', '/reset-password'];

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthContextUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const pathname = usePathname();
  const router = useRouter();

  const refreshUser = useCallback(async (): Promise<AuthContextUser | null> => {
    try {
      const res = await fetch('/api/auth/session', {
        method: 'GET',
        cache: 'no-store',
      });

      if (res.status === 401 || res.status === 403) {
        setUser(null);
        const data = await res.json().catch(() => null);
        if (res.status === 403 && data?.error) {
          setError(data.error);
        } else {
          setError(null);
        }
        return null;
      }

      if (!res.ok) {
        setUser(null);
        return null;
      }

      const data = await res.json();
      setUser(data.user ?? null);
      setError(null);
      return data.user ?? null;
    } catch {
      setUser(null);
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  const signOut = useCallback(async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
      if (isSupabaseConfigured()) {
        const supabase = createSupabaseBrowserClient();
        await supabase.auth.signOut();
      }
    } finally {
      setUser(null);
      setError(null);
      router.push('/login');
      router.refresh();
    }
  }, [router]);

  useEffect(() => {
    refreshUser();
  }, [refreshUser]);

  useEffect(() => {
    if (!isSupabaseConfigured()) return;

    const supabase = createSupabaseBrowserClient();
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') {
        setUser(null);
        if (!PUBLIC_PATHS.includes(pathname)) {
          router.push('/login?reason=session_expired');
          router.refresh();
        }
      } else if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') {
        refreshUser();
      }
    });

    return () => {
      subscription.unsubscribe();
    };
  }, [pathname, refreshUser, router]);

  const value = useMemo(
    () => ({
      user,
      loading,
      error,
      refreshUser,
      signOut,
    }),
    [user, loading, error, refreshUser, signOut]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  return useContext(AuthContext);
}
