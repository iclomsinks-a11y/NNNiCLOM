'use client';

import React, { useState } from 'react';
import { Upload, X } from 'lucide-react';
import { callEdgeFunction, getSupabaseClient } from '@/lib/supabase';
import { useI18n } from '@/contexts/I18nContext';
import type { VaultModule, VaultSubsection } from '@/types/database';

interface DocumentUploadModalProps {
  module: VaultModule;
  subsection: VaultSubsection;
  versionGroupId?: string | null;
  defaultTitle?: string;
  defaultTitleZh?: string;
  accept?: string;
  notifyEvent?: 'technical_drawing_uploaded' | 'negotiation_proposal' | null;
  onClose: () => void;
  onUploaded: () => void;
}

export function DocumentUploadModal({
  module,
  subsection,
  versionGroupId = null,
  defaultTitle = '',
  defaultTitleZh = '',
  accept = '.pdf,.step,.stp,.iges,.igs,.sldprt,.sldasm,.zip,.doc,.docx',
  notifyEvent = null,
  onClose,
  onUploaded,
}: DocumentUploadModalProps) {
  const { t } = useI18n();
  const [title, setTitle] = useState(defaultTitle);
  const [titleZh, setTitleZh] = useState(defaultTitleZh);
  const [changeNotes, setChangeNotes] = useState('');
  const [status, setStatus] = useState<'draft' | 'under_review' | 'approved' | 'signed' | 'active'>(
    module === 'negotiation' && subsection === 'drafts' ? 'draft' : 'active'
  );
  const [file, setFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file) {
      setError('Selecciona un archivo.');
      return;
    }
    const finalTitle = title.trim() || file.name;
    setSubmitting(true);
    setError(null);

    try {
      const signedInfo = await callEdgeFunction<{
        ok: boolean;
        bucket: string;
        storage_path: string;
        token: string;
      }>('vault-signed-url', {
        action: 'upload_document',
        module,
        subsection,
        file_name: file.name,
      });

      const supabase = getSupabaseClient();
      const { error: upErr } = await supabase.storage
        .from(signedInfo.bucket)
        .uploadToSignedUrl(signedInfo.storage_path, signedInfo.token, file, {
          contentType: file.type || 'application/octet-stream',
        });

      if (upErr) {
        throw new Error(upErr.message);
      }

      const ext = file.name.includes('.') ? file.name.split('.').pop()?.toLowerCase() ?? '' : '';

      const { data: docData, error: rpcErr } = await supabase.rpc('create_document_version', {
        p_module: module,
        p_subsection: subsection,
        p_title: finalTitle,
        p_title_zh: titleZh.trim(),
        p_description: '',
        p_file_name: file.name,
        p_file_extension: ext,
        p_mime_type: file.type || 'application/octet-stream',
        p_file_size_bytes: file.size,
        p_storage_bucket: signedInfo.bucket,
        p_storage_path: signedInfo.storage_path,
        p_version_group_id: versionGroupId,
        p_status: status,
        p_change_notes: changeNotes.trim(),
      });

      if (rpcErr) {
        throw new Error(rpcErr.message);
      }

      if (notifyEvent) {
        await callEdgeFunction('send-notification', {
          event: notifyEvent,
          document_title: finalTitle,
          subsection,
          version_number: (docData as { version_number?: number })?.version_number ?? 1,
          change_notes: changeNotes.trim(),
        }).catch(() => {
          // La subida no falla si la notificación tiene advertencia
        });
      }

      onUploaded();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error subiendo documento');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="apple-card w-full max-w-lg rounded-3xl p-6 animate-modal">
        <div className="flex items-center justify-between mb-5">
          <h3 className="text-lg font-semibold tracking-tight">
            {versionGroupId ? t.uploadModal.newVersionTitle : t.uploadModal.title}
          </h3>
          <button
            onClick={onClose}
            className="p-2 rounded-full hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-200 mb-1">
              {t.uploadModal.docTitleEs}
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ej. Plano Retranqueo V2.0 / Contrato Marco"
              className="w-full px-3.5 py-2.5 rounded-xl bg-black/4 dark:bg-white/6 border border-black/10 dark:border-white/10 text-sm outline-none focus:border-blue-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-200 mb-1">
              {t.uploadModal.docTitleZh}
            </label>
            <input
              type="text"
              value={titleZh}
              onChange={(e) => setTitleZh(e.target.value)}
              placeholder="例如：齐平水槽 V2.0 技术图纸"
              className="w-full px-3.5 py-2.5 rounded-xl bg-black/4 dark:bg-white/6 border border-black/10 dark:border-white/10 text-sm outline-none focus:border-blue-500"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-200 mb-1">
                {t.uploadModal.status}
              </label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as typeof status)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-black/4 dark:bg-[#1c1c1e] border border-black/10 dark:border-white/10 text-sm outline-none"
              >
                <option value="active">Activo / 生效</option>
                <option value="draft">Borrador / 草案</option>
                <option value="under_review">En revisión / 审核中</option>
                <option value="approved">Aprobado / 已批准</option>
                <option value="signed">Firmado / 已签署</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-200 mb-1">
                {t.uploadModal.selectFile}
              </label>
              <label className="flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl border border-dashed border-black/20 dark:border-white/20 text-xs font-medium cursor-pointer hover:bg-black/4 dark:hover:bg-white/6 truncate">
                <Upload className="w-4 h-4 shrink-0" />
                <span className="truncate">{file ? file.name : t.uploadModal.selectFile}</span>
                <input
                  type="file"
                  accept={accept}
                  onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                  className="hidden"
                />
              </label>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-200 mb-1">
              {t.uploadModal.changeNotes}
            </label>
            <textarea
              rows={2}
              value={changeNotes}
              onChange={(e) => setChangeNotes(e.target.value)}
              className="w-full px-3.5 py-2 rounded-xl bg-black/4 dark:bg-white/6 border border-black/10 dark:border-white/10 text-sm outline-none focus:border-blue-500"
            />
          </div>

          {error && (
            <div className="text-xs text-red-500 bg-red-500/10 px-3 py-2 rounded-xl">{error}</div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-full text-xs font-medium hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
            >
              {t.uploadModal.cancel}
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2 rounded-full bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 text-xs font-semibold disabled:opacity-50 cursor-pointer"
            >
              {submitting ? t.uploadModal.uploading : t.uploadModal.submit}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
