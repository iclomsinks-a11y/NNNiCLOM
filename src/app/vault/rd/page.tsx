'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Download, Eye, Lock, Plus, Shield, Sparkles } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { DocumentUploadModal } from '@/components/DocumentUploadModal';
import { RdAccessModal } from '@/components/RdAccessModal';
import { WatermarkedPdfViewer } from '@/components/WatermarkedPdfViewer';
import { useAuth } from '@/contexts/AuthContext';
import { useI18n } from '@/contexts/I18nContext';
import { callEdgeFunction, getSupabaseClient } from '@/lib/supabase';
import type { VaultDocument } from '@/types/database';

export default function RdVaultPage() {
  const { profile, hasRdAccess } = useAuth();
  const { lang, t } = useI18n();

  const [docs, setDocs] = useState<VaultDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [showUpload, setShowUpload] = useState(false);
  const [accessDoc, setAccessDoc] = useState<VaultDocument | null>(null);
  const [previewDoc, setPreviewDoc] = useState<{
    url: string;
    fileName: string;
    watermark: string;
  } | null>(null);

  const isOwner = profile?.role === 'owner';

  const loadRdDocs = useCallback(async () => {
    if (!profile || !hasRdAccess) {
      setLoading(false);
      return;
    }
    setLoading(true);
    const supabase = getSupabaseClient();
    const { data } = await supabase
      .from('documents')
      .select('*')
      .eq('module', 'rd')
      .eq('subsection', 'future_rd')
      .eq('is_latest', true)
      .order('created_at', { ascending: false });

    setDocs((data as VaultDocument[]) ?? []);
    setLoading(false);
  }, [profile, hasRdAccess]);

  useEffect(() => {
    loadRdDocs();
  }, [loadRdDocs]);

  const handleOpen = async (doc: VaultDocument, mode: 'preview' | 'download') => {
    try {
      const res = await callEdgeFunction<{
        ok: boolean;
        signed_url: string;
        watermark: { stamp: string };
      }>('vault-signed-url', {
        action: 'read_document',
        document_id: doc.id,
        mode,
      });

      if (mode === 'preview' && doc.file_extension === 'pdf') {
        setPreviewDoc({
          url: res.signed_url,
          fileName: doc.file_name,
          watermark: res.watermark.stamp,
        });
      } else {
        window.open(res.signed_url, '_blank', 'noopener,noreferrer');
      }
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Acceso denegado');
    }
  };

  return (
    <AppShell>
      {!hasRdAccess ? (
        <div className="apple-card rounded-3xl p-10 max-w-lg mx-auto my-8 text-center">
          <Lock className="w-8 h-8 mx-auto text-neutral-600 dark:text-neutral-300 mb-3" />
          <p className="text-sm text-neutral-600 dark:text-neutral-200">{t.vault.noPermission}</p>
        </div>
      ) : (
        <div className="space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-purple-500/15 text-purple-400 text-[13px] font-semibold mb-2">
                <Sparkles className="w-3 h-3" />
                <span>{t.vault.rdPrivateBadge}</span>
              </div>
              <h1 className="text-2xl font-semibold tracking-tight">{t.vault.rd.title}</h1>
              <p className="text-xs text-neutral-600 dark:text-neutral-200 mt-0.5">
                {t.vault.rd.desc}
              </p>
            </div>

            {isOwner && (
              <button
                onClick={() => setShowUpload(true)}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 text-xs font-semibold cursor-pointer self-start"
              >
                <Plus className="w-4 h-4" />
                <span>{t.vault.uploadBtn}</span>
              </button>
            )}
          </div>

          <div className="apple-card rounded-3xl p-5">
            {loading ? (
              <div className="py-8 text-center text-xs text-neutral-600 dark:text-neutral-200">{t.loading}</div>
            ) : docs.length === 0 ? (
              <div className="py-8 text-center text-xs text-neutral-600 dark:text-neutral-200">{t.vault.emptyFolder}</div>
            ) : (
              <div className="divide-y divide-black/6 dark:divide-white/8">
                {docs.map((doc) => (
                  <div
                    key={doc.id}
                    className="py-4 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div>
                      <div className="text-sm font-semibold">
                        {lang === 'zh' && doc.title_zh ? doc.title_zh : doc.title}
                      </div>
                      <div className="text-xs text-neutral-600 dark:text-neutral-200 mt-0.5">
                        {doc.file_name} · {new Date(doc.created_at).toLocaleString()}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {doc.file_extension === 'pdf' && (
                        <button
                          onClick={() => handleOpen(doc, 'preview')}
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-black/6 dark:bg-white/10 text-xs font-medium cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>{t.vault.previewWatermarked}</span>
                        </button>
                      )}
                      <button
                        onClick={() => handleOpen(doc, 'download')}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-black/6 dark:bg-white/10 text-xs font-medium cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>{t.vault.downloadSigned}</span>
                      </button>
                      {isOwner && (
                        <button
                          onClick={() => setAccessDoc(doc)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-purple-500/15 text-purple-400 text-xs font-semibold cursor-pointer"
                        >
                          <Shield className="w-3.5 h-3.5" />
                          <span>{t.vault.manageRdAccess}</span>
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {showUpload && (
        <DocumentUploadModal
          module="rd"
          subsection="future_rd"
          accept=".pdf,.step,.stp,.iges,.igs,.sldprt,.sldasm,.zip,.docx"
          onClose={() => setShowUpload(false)}
          onUploaded={loadRdDocs}
        />
      )}

      {accessDoc && <RdAccessModal document={accessDoc} onClose={() => setAccessDoc(null)} />}

      {previewDoc && (
        <WatermarkedPdfViewer
          pdfUrl={previewDoc.url}
          fileName={previewDoc.fileName}
          watermarkStamp={previewDoc.watermark}
          onClose={() => setPreviewDoc(null)}
        />
      )}
    </AppShell>
  );
}
