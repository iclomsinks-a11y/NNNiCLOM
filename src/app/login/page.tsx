'use client';

import React, { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Loader2, Moon, Sun } from 'lucide-react';
import { callEdgeFunction, getSupabaseClient } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import { useI18n } from '@/contexts/I18nContext';
import { useTheme } from '@/contexts/ThemeContext';
import { IclomLogo } from '@/components/IclomLogo';
import type { LangCode } from '@/types/database';

interface OnboardingStatus {
  ok: boolean;
  owner_initialized: boolean;
  owner_email_hint: string | null;
  invite: {
    email: string;
    full_name: string;
    company: string;
    role: string;
    status: string;
    expires_at: string;
  } | null;
}

function LoginInner() {
  const searchParams = useSearchParams();
  const inviteToken = searchParams.get('invite') ?? '';
  const inviteEmailParam = searchParams.get('email') ?? '';

  const router = useRouter();
  const { session, refreshProfile } = useAuth();
  const { lang, setLang, t } = useI18n();
  const { theme, toggleTheme } = useTheme();

  const [statusLoading, setStatusLoading] = useState(true);
  const [onboarding, setOnboarding] = useState<OnboardingStatus | null>(null);
  const [mode, setMode] = useState<'signin' | 'invite' | 'owner_bootstrap'>('signin');

  const [email, setEmail] = useState(inviteEmailParam);
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [prefLang, setPrefLang] = useState<LangCode>('es');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (session) {
      router.replace('/');
    }
  }, [session, router]);

  useEffect(() => {
    callEdgeFunction<OnboardingStatus>(
      'auth-onboarding',
      { action: 'check_status', invite_token: inviteToken || undefined },
      false
    )
      .then((res) => {
        setOnboarding(res);
        if (inviteToken && res.invite && res.invite.status === 'pending') {
          setMode('invite');
          setEmail(res.invite.email);
          setFullName(res.invite.full_name);
        } else if (!res.owner_initialized && res.owner_email_hint && !inviteToken) {
          setMode('owner_bootstrap');
          setEmail(res.owner_email_hint);
          setFullName('Juan Antonio Abelló Jiménez');
        } else {
          setMode('signin');
        }
      })
      .catch(() => {
        setMode('signin');
      })
      .finally(() => setStatusLoading(false));
  }, [inviteToken]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      const supabase = getSupabaseClient();

      if (mode === 'owner_bootstrap' || mode === 'invite') {
        await callEdgeFunction(
          'auth-onboarding',
          {
            action: 'register_with_invite',
            mode,
            invite_token: inviteToken || undefined,
            email: email.trim().toLowerCase(),
            password,
            full_name: fullName.trim(),
            preferred_language: prefLang,
          },
          false
        );
      }

      const { error: signInErr } = await supabase.auth.signInWithPassword({
        email: email.trim().toLowerCase(),
        password,
      });

      if (signInErr) {
        throw new Error(signInErr.message);
      }

      await refreshProfile();
      router.replace('/');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error de autenticación');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#f5f5f7] dark:bg-[#1c1c1e] text-[#1d1d1f] dark:text-[#f5f5f7]">
      <header className="relative h-16 sm:h-[72px] px-6 flex items-center justify-between">
        <div className="hidden sm:flex items-center gap-2.5">
          <span className="font-semibold text-sm tracking-tight">{t.brand}</span>
        </div>
        <div className="sm:hidden" />

        <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 flex items-center justify-center">
          <IclomLogo size="xl" />
        </div>
        <div className="flex items-center gap-2">
          <div className="inline-flex items-center p-0.5 rounded-full bg-black/6 dark:bg-white/10">
            <button
              onClick={() => setLang('es')}
              className={`px-3 py-1 rounded-full text-xs font-semibold cursor-pointer ${
                lang === 'es' ? 'bg-white dark:bg-neutral-900 shadow-sm' : 'text-neutral-600 dark:text-neutral-200'
              }`}
            >
              ES
            </button>
            <button
              onClick={() => setLang('zh')}
              className={`px-3 py-1 rounded-full text-xs font-semibold cursor-pointer ${
                lang === 'zh' ? 'bg-white dark:bg-neutral-900 shadow-sm' : 'text-neutral-600 dark:text-neutral-200'
              }`}
            >
              简体中文
            </button>
          </div>
          <button
            onClick={toggleTheme}
            className="p-2 rounded-full bg-black/5 dark:bg-white/10 cursor-pointer"
          >
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center p-4">
        <div className="apple-card w-full max-w-md rounded-3xl p-7 sm:p-9 animate-appear">
          {statusLoading ? (
            <div className="py-10 flex flex-col items-center gap-3 text-neutral-600 dark:text-neutral-200">
              <Loader2 className="w-6 h-6 animate-spin" />
              <span className="text-xs">{t.loading}</span>
            </div>
          ) : (
            <>
              <IclomLogo size="lg" className="mb-5" />

              <h1 className="text-2xl font-semibold tracking-tight">
                {mode === 'owner_bootstrap'
                  ? t.login.ownerInitTitle
                  : mode === 'invite'
                  ? t.login.inviteTitle
                  : t.login.title}
              </h1>
              <p className="text-xs text-neutral-600 dark:text-neutral-200 mt-1.5 leading-relaxed">
                {mode === 'owner_bootstrap'
                  ? t.login.ownerInitDesc
                  : mode === 'invite' && onboarding?.invite
                  ? `${t.login.inviteDesc} ${onboarding.invite.role.toUpperCase()}`
                  : t.login.subtitle}
              </p>

              {inviteToken && (!onboarding?.invite || onboarding.invite.status !== 'pending') && (
                <div className="mt-4 p-3 rounded-2xl bg-amber-500/12 border border-amber-500/25 text-xs text-amber-600 dark:text-amber-400">
                  {t.login.invalidInvite}
                </div>
              )}

              <form onSubmit={handleSubmit} className="mt-6 space-y-4">
                {(mode === 'owner_bootstrap' || mode === 'invite') && (
                  <div>
                    <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-200 mb-1">
                      {t.login.fullName}
                    </label>
                    <input
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-black/4 dark:bg-white/6 border border-black/10 dark:border-white/10 text-sm outline-none focus:border-blue-500"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-200 mb-1">
                    {t.login.email}
                  </label>
                  <input
                    type="email"
                    required
                    readOnly={mode === 'owner_bootstrap' || mode === 'invite'}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="nombre@iclom.com"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-black/4 dark:bg-white/6 border border-black/10 dark:border-white/10 text-sm outline-none focus:border-blue-500 read-only:opacity-75"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-200 mb-1">
                    {t.login.password}
                  </label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-black/4 dark:bg-white/6 border border-black/10 dark:border-white/10 text-sm outline-none focus:border-blue-500"
                  />
                </div>

                {(mode === 'owner_bootstrap' || mode === 'invite') && (
                  <div>
                    <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-200 mb-1">
                      {t.login.preferredLang}
                    </label>
                    <select
                      value={prefLang}
                      onChange={(e) => setPrefLang(e.target.value as LangCode)}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-black/4 dark:bg-[#1c1c1e] border border-black/10 dark:border-white/10 text-sm outline-none"
                    >
                      <option value="es">Español</option>
                      <option value="zh">简体中文</option>
                    </select>
                  </div>
                )}

                {error && (
                  <div className="p-3 rounded-xl bg-red-500/12 border border-red-500/20 text-xs text-red-500">
                    {error}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full py-3 rounded-full bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 text-sm font-semibold hover:opacity-90 transition-opacity disabled:opacity-50 cursor-pointer flex items-center justify-center gap-2"
                >
                  {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>{mode === 'signin' ? t.login.signInBtn : t.login.activateBtn}</span>
                </button>
              </form>

              <div className="mt-5 pt-4 border-t border-black/8 dark:border-white/10 text-center">
                {mode !== 'signin' ? (
                  <button
                    type="button"
                    onClick={() => setMode('signin')}
                    className="text-xs text-blue-500 hover:underline cursor-pointer"
                  >
                    {t.login.backToSignIn}
                  </button>
                ) : (
                  <p className="text-[13px] text-neutral-600 dark:text-neutral-200">
                    {t.login.noPublicSignup}
                  </p>
                )}
              </div>
            </>
          )}
        </div>
      </main>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#1c1c1e]" />}>
      <LoginInner />
    </Suspense>
  );
}
