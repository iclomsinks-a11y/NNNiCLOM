'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  ChevronDown,
  ChevronUp,
  Loader2,
  Pin,
  Printer,
  Send,
  ShieldCheck,
  X,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { AudioPlayer } from '@/components/AudioPlayer';
import { VoiceRecorder } from '@/components/VoiceRecorder';
import { useAuth } from '@/contexts/AuthContext';
import { useI18n } from '@/contexts/I18nContext';
import { ICLOM_GLOSSARY } from '@/lib/glossary';
import { callEdgeFunction, getSupabaseClient } from '@/lib/supabase';
import type {
  ChatChannel,
  ChatChannelSlug,
  ChatMessage,
  PinnedAgreement,
  Profile,
  TtsVoice,
} from '@/types/database';

export default function ChatPage() {
  const { profile } = useAuth();
  const { lang, t } = useI18n();

  const [channels, setChannels] = useState<ChatChannel[]>([]);
  const [activeSlug, setActiveSlug] = useState<ChatChannelSlug>('negociacion');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [agreements, setAgreements] = useState<PinnedAgreement[]>([]);
  const [profilesMap, setProfilesMap] = useState<Record<string, Profile>>({});
  const [expandedOriginals, setExpandedOriginals] = useState<Record<string, boolean>>({});
  const [freshAudioUrls, setFreshAudioUrls] = useState<Record<string, string>>({});

  const [voice, setVoice] = useState<TtsVoice>('Kore');
  const [textInput, setTextInput] = useState('');
  const [sending, setSending] = useState(false);
  const [pinningId, setPinningId] = useState<string | null>(null);
  const [showGlossary, setShowGlossary] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (profile?.preferred_voice) setVoice(profile.preferred_voice);
  }, [profile]);

  const activeChannel = channels.find((c) => c.slug === activeSlug) ?? null;

  const loadChannelData = useCallback(async (channelId: string) => {
    const supabase = getSupabaseClient();
    const [mRes, aRes] = await Promise.all([
      supabase
        .from('chat_messages')
        .select('*')
        .eq('channel_id', channelId)
        .order('created_at', { ascending: true }),
      supabase
        .from('pinned_agreements')
        .select('*')
        .eq('channel_id', channelId)
        .order('pinned_at', { ascending: false }),
    ]);
    setMessages((mRes.data as ChatMessage[]) ?? []);
    setAgreements((aRes.data as PinnedAgreement[]) ?? []);
  }, []);

  useEffect(() => {
    const supabase = getSupabaseClient();
    Promise.all([
      supabase.from('channels').select('*').order('slug'),
      supabase.from('profiles').select('*'),
    ]).then(([chRes, prRes]) => {
      const chList = (chRes.data as ChatChannel[]) ?? [];
      setChannels(chList);
      if (chList.length > 0) {
        setActiveSlug((prev) => (chList.some((c) => c.slug === prev) ? prev : chList[0].slug));
      }
      const map: Record<string, Profile> = {};
      for (const p of (prRes.data as Profile[]) ?? []) {
        map[p.id] = p;
      }
      setProfilesMap(map);
    });
  }, []);

  useEffect(() => {
    if (!activeChannel) return;
    loadChannelData(activeChannel.id);

    const supabase = getSupabaseClient();
    const sub = supabase
      .channel(`chat-${activeChannel.id}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'chat_messages', filter: `channel_id=eq.${activeChannel.id}` },
        (payload) => {
          if (payload.eventType === 'INSERT') {
            const msg = payload.new as ChatMessage;
            setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
          } else if (payload.eventType === 'UPDATE') {
            const msg = payload.new as ChatMessage;
            setMessages((prev) => prev.map((m) => (m.id === msg.id ? msg : m)));
          }
        }
      )
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'pinned_agreements', filter: `channel_id=eq.${activeChannel.id}` },
        (payload) => {
          const ag = payload.new as PinnedAgreement;
          setAgreements((prev) => (prev.some((a) => a.id === ag.id) ? prev : [ag, ...prev]));
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(sub);
    };
  }, [activeChannel, loadChannelData]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  const sendMessage = async (payload: {
    input_type: 'text' | 'audio';
    text?: string;
    audio_base64?: string;
    audio_mime_type?: string;
  }) => {
    setSending(true);
    setError(null);
    try {
      const res = await callEdgeFunction<{
        ok: boolean;
        message: ChatMessage;
        translated_audio_url?: string | null;
        tts_warning?: string | null;
      }>('chat-translate-tts', {
        channel_slug: activeSlug,
        voice_name: voice,
        ...payload,
      });

      if (res.message) {
        setMessages((prev) =>
          prev.some((m) => m.id === res.message.id) ? prev : [...prev, res.message]
        );
        if (res.translated_audio_url) {
          setFreshAudioUrls((prev) => ({ ...prev, [res.message.id]: res.translated_audio_url! }));
        }
      }
      if (res.tts_warning) {
        setError(`TTS aviso: ${res.tts_warning}`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error enviando mensaje');
    } finally {
      setSending(false);
    }
  };

  const handleTextSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = textInput.trim();
    if (!trimmed || sending) return;
    setTextInput('');
    await sendMessage({ input_type: 'text', text: trimmed });
  };

  const handlePinAgreement = async (messageId: string) => {
    setPinningId(messageId);
    try {
      const supabase = getSupabaseClient();
      const { data, error: rpcErr } = await supabase.rpc('pin_message_as_agreement', {
        p_message_id: messageId,
        p_note: '',
      });
      if (rpcErr) throw new Error(rpcErr.message);
      if (data) {
        const ag = data as PinnedAgreement;
        setAgreements((prev) => (prev.some((a) => a.id === ag.id) ? prev : [ag, ...prev]));
        setMessages((prev) =>
          prev.map((m) => (m.id === messageId ? { ...m, is_pinned_agreement: true } : m))
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error fijando acuerdo');
    } finally {
      setPinningId(null);
    }
  };

  return (
    <AppShell>
      <div className="space-y-4">
        {/* Header & channel tabs */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">{t.chat.title}</h1>
            <p className="text-xs text-neutral-600 dark:text-neutral-200 mt-0.5">{t.chat.subtitle}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Voice selector */}
            <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full apple-card text-xs">
              <span className="text-neutral-600 dark:text-neutral-200">{t.chat.voiceLabel}:</span>
              <select
                value={voice}
                onChange={(e) => setVoice(e.target.value as TtsVoice)}
                className="bg-transparent font-semibold outline-none cursor-pointer"
              >
                <option value="Kore" className="dark:bg-[#242427]">
                  Kore
                </option>
                <option value="Zephyr" className="dark:bg-[#242427]">
                  Zephyr
                </option>
              </select>
            </div>

            <button
              type="button"
              onClick={() => setShowGlossary(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full apple-card text-xs font-medium hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
            >
              <BookOpen className="w-3.5 h-3.5 text-blue-500" />
              <span>{t.chat.glossaryBtn}</span>
            </button>
          </div>
        </div>

        {/* Channel switcher */}
        <div className="inline-flex p-1 rounded-2xl bg-black/6 dark:bg-white/8 gap-1">
          {channels.map((ch) => {
            const active = activeSlug === ch.slug;
            return (
              <button
                key={ch.slug}
                onClick={() => setActiveSlug(ch.slug)}
                className={`px-4 py-2 rounded-xl text-xs font-semibold transition-all duration-200 cursor-pointer ${
                  active
                    ? 'bg-white dark:bg-[#242427] text-neutral-900 dark:text-white shadow-sm'
                    : 'text-neutral-600 dark:text-neutral-200 hover:text-neutral-900 dark:hover:text-white'
                }`}
              >
                {t.chat.channels[ch.slug]}
              </button>
            );
          })}
        </div>

        {/* Main 2-column layout: Chat stream + Immutable Minutes panel */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Chat Column */}
          <div className="lg:col-span-8 apple-card rounded-3xl flex flex-col h-[68vh] min-h-[480px] overflow-hidden">
            {activeChannel && (
              <div className="px-5 py-3 border-b border-black/8 dark:border-white/10 text-xs text-neutral-600 dark:text-neutral-200">
                {lang === 'zh'
                  ? activeChannel.description_zh
                  : lang === 'en'
                  ? activeChannel.description_en || activeChannel.description_es
                  : activeChannel.description_es}
              </div>
            )}

            <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
              {messages.length === 0 ? (
                <div className="h-full flex items-center justify-center text-xs text-neutral-600 dark:text-neutral-200 text-center px-6">
                  {t.chat.emptyChannel}
                </div>
              ) : (
                messages.map((msg) => {
                  const sender = profilesMap[msg.sender_id];
                  const isMine = msg.sender_id === profile?.id;
                  const showOrig = Boolean(expandedOriginals[msg.id]);
                  const primaryText =
                    msg.translations?.[lang] ||
                    (msg.idioma_detectado === lang ? msg.texto_original : msg.texto_traducido);
                  const secondaryText =
                    primaryText !== msg.texto_original ? msg.texto_original : msg.texto_traducido;

                  return (
                    <div
                      key={msg.id}
                      className={`flex flex-col animate-appear ${isMine ? 'items-end' : 'items-start'}`}
                    >
                      <div className="flex items-center gap-2 mb-1 px-1">
                        <span className="text-[13px] font-semibold">
                          {sender?.full_name ?? 'Colaborador'}
                        </span>
                        <span className="text-[12px] text-neutral-600 dark:text-neutral-300 uppercase">
                          {sender?.role ?? ''} · {msg.idioma_detectado.toUpperCase()}→
                          {msg.target_language.toUpperCase()}
                        </span>
                        <span className="text-[12px] text-neutral-600 dark:text-neutral-300">
                          {new Date(msg.created_at).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>

                      <div
                        className={`max-w-[92%] sm:max-w-[82%] rounded-2xl p-4 space-y-2.5 ${
                          isMine
                            ? 'bg-neutral-900 text-white dark:bg-white dark:text-neutral-900'
                            : 'bg-black/5 dark:bg-white/8'
                        }`}
                      >
                        <p className="text-sm leading-relaxed whitespace-pre-wrap">{primaryText}</p>

                        {/* Collapsible original/other language text */}
                        <div>
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedOriginals((prev) => ({ ...prev, [msg.id]: !prev[msg.id] }))
                            }
                            className="inline-flex items-center gap-1 text-[13px] opacity-90 hover:opacity-100 cursor-pointer"
                          >
                            {showOrig ? (
                              <ChevronUp className="w-3.5 h-3.5" />
                            ) : (
                              <ChevronDown className="w-3.5 h-3.5" />
                            )}
                            <span>{showOrig ? t.chat.hideOriginal : t.chat.showOriginal}</span>
                          </button>

                          {showOrig && (
                            <div className="mt-2 pt-2 border-t border-current/15 text-xs opacity-95 leading-relaxed whitespace-pre-wrap">
                              {secondaryText}
                            </div>
                          )}
                        </div>

                        {/* Actions: Audio Player + Pin as Agreement */}
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          {msg.translated_audio_path && (
                            <div className="text-neutral-900 dark:text-white">
                              <AudioPlayer
                                storagePath={msg.translated_audio_path}
                                initialUrl={freshAudioUrls[msg.id] ?? null}
                                label={`${t.chat.playAudio} (${msg.tts_voice})`}
                              />
                            </div>
                          )}

                          {msg.is_pinned_agreement ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 text-[13px] font-semibold">
                              <ShieldCheck className="w-3 h-3" />
                              {t.chat.pinnedBadge}
                            </span>
                          ) : (
                            <button
                              type="button"
                              disabled={pinningId === msg.id}
                              onClick={() => handlePinAgreement(msg.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-blue-500/15 text-blue-600 dark:text-blue-300 hover:bg-blue-500/25 text-[13px] font-semibold transition-colors cursor-pointer"
                            >
                              <Pin className="w-3 h-3" />
                              <span>{t.chat.pinAgreement}</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
              <div ref={bottomRef} />
            </div>

            {error && (
              <div className="px-4 py-2 bg-amber-500/12 text-amber-500 text-xs border-t border-amber-500/20">
                {error}
              </div>
            )}

            {/* Composer */}
            <form
              onSubmit={handleTextSubmit}
              className="p-3 sm:p-4 border-t border-black/8 dark:border-white/10 flex items-center gap-2"
            >
              <VoiceRecorder
                disabled={sending}
                onRecorded={(audioBase64, mimeType) =>
                  sendMessage({
                    input_type: 'audio',
                    audio_base64: audioBase64,
                    audio_mime_type: mimeType,
                  })
                }
              />

              <input
                type="text"
                disabled={sending}
                value={textInput}
                onChange={(e) => setTextInput(e.target.value)}
                placeholder={sending ? t.chat.processing : t.chat.placeholder}
                className="flex-1 px-4 py-2.5 rounded-full bg-black/5 dark:bg-white/8 text-sm outline-none focus:ring-2 focus:ring-blue-500/40"
              />

              <button
                type="submit"
                disabled={sending || !textInput.trim()}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 text-xs font-semibold disabled:opacity-40 cursor-pointer"
              >
                {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                <span className="hidden sm:inline">{t.chat.send}</span>
              </button>
            </form>
          </div>

          {/* Side Panel: Immutable Minutes ("Actas Inmutables") */}
          <div className="lg:col-span-4 apple-card rounded-3xl p-5 flex flex-col max-h-[68vh]">
            <div className="flex items-start justify-between gap-2 pb-3 border-b border-black/8 dark:border-white/10">
              <div>
                <h2 className="text-sm font-semibold tracking-tight">{t.chat.minutesTitle}</h2>
                <p className="text-[13px] text-neutral-600 dark:text-neutral-200">
                  {t.chat.minutesSubtitle}
                </p>
              </div>
              {agreements.length > 0 && (
                <button
                  type="button"
                  onClick={() => window.print()}
                  title={t.chat.printMinutes}
                  className="p-2 rounded-full hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                >
                  <Printer className="w-4 h-4" />
                </button>
              )}
            </div>

            <div className="flex-1 overflow-y-auto pt-3 space-y-3">
              {agreements.length === 0 ? (
                <p className="text-xs text-neutral-600 dark:text-neutral-200 leading-relaxed py-6 text-center">
                  {t.chat.minutesEmpty}
                </p>
              ) : (
                agreements.map((ag) => (
                  <div
                    key={ag.id}
                    className="p-3.5 rounded-2xl bg-black/4 dark:bg-white/5 border border-black/6 dark:border-white/8 space-y-1.5 animate-appear"
                  >
                    <div className="flex items-center justify-between">
                      <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[12px] font-semibold">
                        ACTA-{String(ag.agreement_number).padStart(3, '0')}
                      </span>
                      <span className="text-[12px] text-neutral-600 dark:text-neutral-300">
                        {new Date(ag.pinned_at).toLocaleDateString()}
                      </span>
                    </div>
                    <p className="text-xs font-medium leading-relaxed">{ag.snapshot_original}</p>
                    <p className="text-xs text-neutral-600 dark:text-neutral-200 leading-relaxed border-t border-black/6 dark:border-white/8 pt-1.5">
                      {ag.snapshot_translated}
                    </p>
                    <div className="text-[12px] font-mono text-neutral-600 dark:text-neutral-300 truncate">
                      SHA-256: {ag.content_sha256}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Glossary Modal */}
      {showGlossary && (
        <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="apple-card w-full max-w-md rounded-3xl p-6 animate-modal">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-semibold">{t.chat.glossaryBtn}</h3>
              <button
                onClick={() => setShowGlossary(false)}
                className="p-1.5 rounded-full hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="divide-y divide-black/6 dark:divide-white/8">
              {ICLOM_GLOSSARY.map((item) => (
                <div key={item.es} className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1 sm:gap-3 text-sm">
                  <span className="font-medium">{lang === 'en' ? item.en : item.es}</span>
                  <span className="text-blue-500 font-semibold">{item.zh}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
