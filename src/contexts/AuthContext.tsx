'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { getSupabaseClient } from '@/lib/supabase';
import type { Profile } from '@/types/database';

interface AuthContextValue {
  session: Session | null;
  profile: Profile | null;
  profileError: string | null;
  hasRdAccess: boolean;
  loading: boolean;
  refreshProfile: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [hasRdAccess, setHasRdAccess] = useState(false);
  const [loading, setLoading] = useState(true);

  const loadProfileData = useCallback(async (uid: string) => {
    const supabase = getSupabaseClient();
    setProfileError(null);

    try {
      const { data: prof, error: profErr } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', uid)
        .maybeSingle();

      if (profErr) {
        setProfile(null);
        setHasRdAccess(false);
        setProfileError(profErr.message);
        return;
      }

      if (!prof) {
        setProfile(null);
        setHasRdAccess(false);
        setProfileError('Perfil de usuario no encontrado en la base de datos.');
        return;
      }

      setProfile(prof as Profile);

      if (prof.role === 'owner') {
        setHasRdAccess(true);
      } else {
        const { data: rdFlag } = await supabase.rpc('user_has_any_rd_access', { uid });
        setHasRdAccess(Boolean(rdFlag));
      }
    } catch (err) {
      setProfile(null);
      setHasRdAccess(false);
      setProfileError(err instanceof Error ? err.message : 'Error cargando el perfil');
    }
  }, []);

  const refreshProfile = useCallback(async () => {
    setLoading(true);
    try {
      const supabase = getSupabaseClient();
      const { data } = await supabase.auth.getSession();
      const current = data.session;
      setSession(current);
      if (current?.user?.id) {
        await loadProfileData(current.user.id);
      } else {
        setProfile(null);
        setProfileError(null);
        setHasRdAccess(false);
      }
    } finally {
      setLoading(false);
    }
  }, [loadProfileData]);

  useEffect(() => {
    const supabase = getSupabaseClient();
    let active = true;

    supabase.auth
      .getSession()
      .then(async ({ data }) => {
        if (!active) return;
        setSession(data.session);
        if (data.session?.user?.id) {
          await loadProfileData(data.session.user.id);
        }
      })
      .catch((err) => {
        if (active) {
          setProfileError(err instanceof Error ? err.message : 'Error verificando sesión');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    const { data: sub } = supabase.auth.onAuthStateChange(async (_event, nextSession) => {
      if (!active) return;
      setSession(nextSession);
      if (nextSession?.user?.id) {
        await loadProfileData(nextSession.user.id);
      } else {
        setProfile(null);
        setProfileError(null);
        setHasRdAccess(false);
      }
      if (active) setLoading(false);
    });

    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, [loadProfileData]);

  const signOut = async () => {
    const supabase = getSupabaseClient();
    await supabase.auth.signOut();
    setSession(null);
    setProfile(null);
    setProfileError(null);
    setHasRdAccess(false);
  };

  return (
    <AuthContext.Provider
      value={{ session, profile, profileError, hasRdAccess, loading, refreshProfile, signOut }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
