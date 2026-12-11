'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Check, Loader2, Mail, Shield, UserPlus } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { useAuth } from '@/contexts/AuthContext';
import { useI18n } from '@/contexts/I18nContext';
import { callEdgeFunction, getSupabaseClient } from '@/lib/supabase';
import type {
  AppRole,
  DocumentAccessLog,
  FolderPermission,
  Invitation,
  Profile,
  VaultModule,
  VaultSubsection,
} from '@/types/database';

const FOLDER_MATRIX: Array<{ module: VaultModule; subsection: VaultSubsection; label: string }> = [
  { module: 'negotiation', subsection: 'drafts', label: 'Negociación · Borradores' },
  { module: 'negotiation', subsection: 'signed_contract', label: 'Negociación · Contrato Firme' },
  { module: 'legal', subsection: 'nnn_agreements', label: 'Legal · Acuerdos NNN' },
  { module: 'legal', subsection: 'ip_patents', label: 'Legal · Patentes' },
  { module: 'engineering', subsection: 'v1_0', label: 'Ingeniería · V1.0' },
  { module: 'engineering', subsection: 'v2_0', label: 'Ingeniería · V2.0' },
  { module: 'engineering', subsection: 'titanium_series', label: 'Ingeniería · Titanium' },
];

export default function AdminPage() {
  const { profile } = useAuth();
  const { t } = useI18n();

  const [users, setUsers] = useState<Profile[]>([]);
  const [invitations, setInvitations] = useState<Invitation[]>([]);
  const [permissions, setPermissions] = useState<FolderPermission[]>([]);
  const [logs, setLogs] = useState<DocumentAccessLog[]>([]);

  const [invEmail, setInvEmail] = useState('');
  const [invName, setInvName] = useState('');
  const [invCompany, setInvCompany] = useState('');
  const [invRole, setInvRole] = useState<AppRole>('engineer');
  const [invFolders, setInvFolders] = useState<VaultSubsection[]>(['v1_0', 'v2_0', 'titanium_series']);
  const [sending, setSending] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const isOwner = profile?.role === 'owner';
  const canInvite = profile?.role === 'owner' || profile?.role === 'partner';

  const loadAdminData = useCallback(async () => {
    if (!profile || !canInvite) return;
    const supabase = getSupabaseClient();
    const [uRes, iRes, pRes, lRes] = await Promise.all([
      supabase.from('profiles').select('*').order('created_at', { ascending: true }),
      supabase.from('invitations').select('*').order('created_at', { ascending: false }).limit(20),
      isOwner ? supabase.from('folder_permissions').select('*') : Promise.resolve({ data: [] }),
      isOwner
        ? supabase.from('document_access_logs').select('*').order('created_at', { ascending: false }).limit(30)
        : Promise.resolve({ data: [] }),
    ]);

    setUsers((uRes.data as Profile[]) ?? []);
    setInvitations((iRes.data as Invitation[]) ?? []);
    setPermissions((pRes.data as FolderPermission[]) ?? []);
    setLogs((lRes.data as DocumentAccessLog[]) ?? []);
  }, [profile, canInvite, isOwner]);

  useEffect(() => {
    loadAdminData();
  }, [loadAdminData]);

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setSending(true);
    setFeedback(null);
    setError(null);
    try {
      const res = await callEdgeFunction<{
        ok: boolean;
        invite_url: string;
        email_sent: boolean;
        email_warning?: string | null;
      }>('invite-collaborator', {
        email: invEmail.trim().toLowerCase(),
        full_name: invName.trim(),
        company: invCompany.trim(),
        role: invRole,
        default_folders: invFolders,
      });

      setFeedback(
        `${t.admin.inviteSentOk} (${res.email_sent ? 'Email enviado' : res.email_warning ?? 'Enlace listo'})`
      );
      setInvEmail('');
      setInvName('');
      setInvCompany('');
      await loadAdminData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error enviando invitación');
    } finally {
      setSending(false);
    }
  };

  const togglePermission = async (
    targetUserId: string,
    mod: VaultModule,
    sub: VaultSubsection,
    field: 'can_read' | 'can_upload'
  ) => {
    if (!isOwner || !profile) return;
    const supabase = getSupabaseClient();
    const current = permissions.find(
      (p) => p.user_id === targetUserId && p.module === mod && p.subsection === sub
    );
    const nextRead = field === 'can_read' ? !(current?.can_read ?? false) : current?.can_read ?? true;
    const nextUpload = field === 'can_upload' ? !(current?.can_upload ?? false) : current?.can_upload ?? false;

    const { data } = await supabase
      .from('folder_permissions')
      .upsert(
        {
          user_id: targetUserId,
          module: mod,
          subsection: sub,
          can_read: nextRead || nextUpload,
          can_upload: nextUpload,
          granted_by: profile.id,
        },
        { onConflict: 'user_id,module,subsection' }
      )
      .select('*')
      .single();

    if (data) {
      setPermissions((prev) => {
        const filtered = prev.filter(
          (p) => !(p.user_id === targetUserId && p.module === mod && p.subsection === sub)
        );
        return [...filtered, data as FolderPermission];
      });
    }
  };

  if (!canInvite) {
    return (
      <AppShell>
        <div className="apple-card rounded-3xl p-8 text-center text-xs text-neutral-600 dark:text-neutral-200">
          {t.vault.noPermission}
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{t.admin.title}</h1>
          <p className="text-xs text-neutral-600 dark:text-neutral-200 mt-0.5">{t.admin.subtitle}</p>
        </div>

        {/* Invite Form */}
        <section className="apple-card rounded-3xl p-6 space-y-4">
          <div className="flex items-center gap-2">
            <UserPlus className="w-5 h-5 text-blue-500" />
            <h2 className="text-base font-semibold">{t.admin.inviteSection}</h2>
          </div>

          <form onSubmit={handleInvite} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <input
              type="email"
              required
              value={invEmail}
              onChange={(e) => setInvEmail(e.target.value)}
              placeholder={t.admin.inviteEmail}
              className="px-3.5 py-2.5 rounded-xl bg-black/4 dark:bg-white/6 border border-black/10 dark:border-white/10 text-sm outline-none"
            />
            <input
              type="text"
              required
              value={invName}
              onChange={(e) => setInvName(e.target.value)}
              placeholder={t.admin.inviteName}
              className="px-3.5 py-2.5 rounded-xl bg-black/4 dark:bg-white/6 border border-black/10 dark:border-white/10 text-sm outline-none"
            />
            <input
              type="text"
              value={invCompany}
              onChange={(e) => setInvCompany(e.target.value)}
              placeholder={t.admin.inviteCompany}
              className="px-3.5 py-2.5 rounded-xl bg-black/4 dark:bg-white/6 border border-black/10 dark:border-white/10 text-sm outline-none"
            />
            <select
              value={invRole}
              onChange={(e) => setInvRole(e.target.value as AppRole)}
              className="px-3.5 py-2.5 rounded-xl bg-black/4 dark:bg-[#1c1c1e] border border-black/10 dark:border-white/10 text-sm outline-none"
            >
              {isOwner && <option value="partner">Partner (Carl)</option>}
              <option value="legal">Legal</option>
              <option value="engineer">Engineer</option>
            </select>

            <div className="sm:col-span-2 lg:col-span-4 flex flex-wrap gap-2 pt-1">
              {FOLDER_MATRIX.map((f) => {
                const checked = invFolders.includes(f.subsection);
                return (
                  <button
                    key={f.subsection}
                    type="button"
                    onClick={() =>
                      setInvFolders((prev) =>
                        checked ? prev.filter((x) => x !== f.subsection) : [...prev, f.subsection]
                      )
                    }
                    className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs cursor-pointer transition-colors ${
                      checked
                        ? 'bg-blue-500/15 text-blue-500 font-semibold'
                        : 'bg-black/5 dark:bg-white/8 text-neutral-600 dark:text-neutral-200'
                    }`}
                  >
                    {checked && <Check className="w-3 h-3" />}
                    <span>{f.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="sm:col-span-2 lg:col-span-4 flex items-center justify-between gap-3 pt-2">
              <button
                type="submit"
                disabled={sending}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Mail className="w-4 h-4" />}
                <span>{t.admin.sendInvite}</span>
              </button>

              {feedback && <span className="text-xs text-emerald-500 font-medium">{feedback}</span>}
              {error && <span className="text-xs text-red-500">{error}</span>}
            </div>
          </form>
        </section>

        {/* Recent Invitations */}
        <section className="apple-card rounded-3xl p-6 space-y-3">
          <h2 className="text-base font-semibold">{t.admin.invitationsSection}</h2>
          <div className="divide-y divide-black/6 dark:divide-white/8 text-xs">
            {invitations.map((inv) => (
              <div key={inv.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-semibold">{inv.full_name}</span> · {inv.email} ·{' '}
                  <span className="uppercase font-medium">{inv.role}</span>
                </div>
                <span
                  className={`px-2.5 py-0.5 rounded-full font-semibold ${
                    inv.status === 'accepted'
                      ? 'bg-emerald-500/15 text-emerald-500'
                      : 'bg-amber-500/15 text-amber-500'
                  }`}
                >
                  {inv.status}
                </span>
              </div>
            ))}
          </div>
        </section>

        {/* Granular Folder Permissions (Owner only) */}
        {isOwner && (
          <section className="apple-card rounded-3xl p-6 space-y-4">
            <div className="flex items-center gap-2">
              <Shield className="w-5 h-5 text-blue-500" />
              <h2 className="text-base font-semibold">{t.admin.usersSection}</h2>
            </div>
            <div className="space-y-4">
              {users
                .filter((u) => u.role !== 'owner')
                .map((u) => (
                  <div key={u.id} className="p-4 rounded-2xl bg-black/4 dark:bg-white/5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="text-sm font-semibold">{u.full_name}</span>
                        <span className="text-xs text-neutral-600 dark:text-neutral-200 ml-2">
                          {u.email} · {u.role.toUpperCase()}
                        </span>
                      </div>
                      <span
                        className={`text-[13px] font-semibold px-2 py-0.5 rounded-full ${
                          u.nda_accepted
                            ? 'bg-emerald-500/15 text-emerald-500'
                            : 'bg-amber-500/15 text-amber-500'
                        }`}
                      >
                        {u.nda_accepted ? 'NNN OK' : 'NNN Pendiente'}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
                      {FOLDER_MATRIX.map((f) => {
                        const perm = permissions.find(
                          (p) => p.user_id === u.id && p.module === f.module && p.subsection === f.subsection
                        );
                        return (
                          <div
                            key={f.subsection}
                            className="flex items-center justify-between px-3 py-2 rounded-xl bg-white dark:bg-[#1c1c1e] border border-black/6 dark:border-white/8 text-xs"
                          >
                            <span className="truncate pr-2">{f.label}</span>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                onClick={() => togglePermission(u.id, f.module, f.subsection, 'can_read')}
                                className={`px-2 py-0.5 rounded-md font-semibold cursor-pointer ${
                                  perm?.can_read
                                    ? 'bg-blue-500/20 text-blue-500'
                                    : 'bg-black/5 dark:bg-white/10 text-neutral-600 dark:text-neutral-300'
                                }`}
                              >
                                Ver
                              </button>
                              <button
                                onClick={() => togglePermission(u.id, f.module, f.subsection, 'can_upload')}
                                className={`px-2 py-0.5 rounded-md font-semibold cursor-pointer ${
                                  perm?.can_upload
                                    ? 'bg-emerald-500/20 text-emerald-500'
                                    : 'bg-black/5 dark:bg-white/10 text-neutral-600 dark:text-neutral-300'
                                }`}
                              >
                                Subir
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
            </div>
          </section>
        )}

        {/* Watermark & Access Audit Logs */}
        {isOwner && logs.length > 0 && (
          <section className="apple-card rounded-3xl p-6 space-y-3">
            <h2 className="text-base font-semibold">{t.admin.auditSection}</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="text-neutral-600 dark:text-neutral-200 border-b border-black/8 dark:border-white/10">
                  <tr>
                    <th className="py-2 pr-4">Acción</th>
                    <th className="py-2 pr-4">Sello / Marca de agua</th>
                    <th className="py-2">Fecha</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-black/6 dark:divide-white/8">
                  {logs.map((l) => (
                    <tr key={l.id}>
                      <td className="py-2 pr-4 font-semibold">{l.action}</td>
                      <td className="py-2 pr-4 text-neutral-600 dark:text-neutral-200">{l.watermark_stamp}</td>
                      <td className="py-2">{new Date(l.created_at).toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </div>
    </AppShell>
  );
}
