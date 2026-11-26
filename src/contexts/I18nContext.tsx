'use client';

import React, { createContext, useContext, useEffect, useState } from 'react';
import { tDict } from '@/lib/i18n';
import type { LangCode } from '@/types/database';

interface I18nContextValue {
  lang: LangCode;
  setLang: (lang: LangCode) => void;
  t: ReturnType<typeof tDict>;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<LangCode>('es');

  useEffect(() => {
    const saved = typeof window !== 'undefined' ? window.localStorage.getItem('nnniclom_lang') : null;
    if (saved === 'es' || saved === 'zh') {
      setLangState(saved);
    }
  }, []);

  const setLang = (next: LangCode) => {
    setLangState(next);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem('nnniclom_lang', next);
    }
  };

  return (
    <I18nContext.Provider value={{ lang, setLang, t: tDict(lang) }}>
      {children}
    </I18nContext.Provider>
  );
}

export function useI18n() {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error('useI18n must be used inside I18nProvider');
  return ctx;
}
