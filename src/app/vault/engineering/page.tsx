'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Box, Download, Eye, FileText, Plus } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { DocumentUploadModal } from '@/components/DocumentUploadModal';
import { NdaGateBanner } from '@/components/NdaGateBanner';
import { WatermarkedPdfViewer } from '@/components/WatermarkedPdfViewer';
import { useAuth } from '@/contexts/AuthContext';
import { useI18n } from '@/contexts/I18nContext';
import { callEdgeFunction, getSupabaseClient } from '@/lib/supabase';
import type { VaultDocument, VaultSubsection } from '@/types/database';

const CAD_EXTENSIONS = new Set(['step', 'stp', 'iges', 'igs', 'sldprt', 'sldasm', 'zip']);

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1048576) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1048576).toFixed(1)} MB`;
}

export default function EngineeringVaultPage() {
  const { profile } = useAuth();
  const { lang, t } = useI18n();

  const [tab, setTab] = useState<'v1_0' | 'v2_0' | 'titanium_series'>('v1_0');
  const [docs, setDocs] = useState<VaultDocument[]>([]);
  const [canUpload, setCanUpload] = useState(false);
  const [loading, setLoading] = useState(true);
  const [showUpload, setShowUpload] = useState(false);
  const [previewDoc, setPreviewDoc] = useState<{
    url: string;
    fileName: string;
    watermark: string;
  } | null>(null);

  const ndaCleared = profile ? profile.role === 'owner' || profile.nda_accepted : false;

  const loadEngineeringDocs = useCallback(async (sub: VaultSubsection) => {
    if (!profile || !ndaCleared) {
      setLoading(false);
      return;
    }
    setLoading(true);
    const supabase = getSupabaseClient();
    const [{ data }, { data: writeOk }] = await Promise.all([
      supabase
        .from('documents')
        .select('*')
        .eq('module', 'engineering')
        .eq('subsection', sub)
        .eq('is_latest', true)
        .order('created_at', { ascending: false }),
      supabase.rpc('has_folder_access', {
        uid: profile.id,
        mod: 'engineering',
        sub,
        need_write: true,
      }),
    ]);
    setDocs((data as VaultDocument[]) ?? []);
    setCanUpload(Boolean(writeOk));
    setLoading(false);
  }, [profile, ndaCleared]);

  useEffect(() => {
    loadEngineeringDocs(tab);
  }, [tab, loadEngineeringDocs]);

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
      alert(err instanceof Error ? err.message : 'Error abriendo archivo técnico');
    }
  };

  return (
    <AppShell>
      {!ndaCleared ? (
        <NdaGateBanner blocking />
      ) : (
        <div className="space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h1 className="text-2xl font-semibold tracking-tight">
                {t.vault.engineering.title}
              </h1>
              <p className="text-xs text-neutral-600 dark:text-neutral-200 mt-0.5">
                {t.vault.engineering.desc}
              </p>
            </div>

            {canUpload && (
              <button
                onClick={() => setShowUpload(true)}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 text-xs font-semibold cursor-pointer self-start"
              >
                <Plus className="w-4 h-4" />
                <span>{t.vault.uploadBtn}</span>
              </button>
            )}
          </div>

          {/* Series Tabs: V1.0 | V2.0 | Titanium Series */}
          <div className="inline-flex p-1 rounded-2xl bg-black/6 dark:bg-white/8 gap-1">
            {(['v1_0', 'v2_0', 'titanium_series'] as const).map((sub) => (
              <button
                key={sub}
                onClick={() => setTab(sub)}
                className={`px-4 py-2 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                  tab === sub
                    ? 'bg-white dark:bg-[#242427] text-neutral-900 dark:text-white shadow-sm'
                    : 'text-neutral-600 dark:text-neutral-200'
                }`}
              >
                {t.vault.engineering[sub]}
              </button>
            ))}
          </div>

          <div className="apple-card rounded-3xl p-5">
            {loading ? (
              <div className="py-8 text-center text-xs text-neutral-600 dark:text-neutral-200">{t.loading}</div>
            ) : docs.length === 0 ? (
              <div className="py-10 text-center text-xs text-neutral-600 dark:text-neutral-200">
                {t.vault.emptyFolder}
              </div>
            ) : (
              <div className="divide-y divide-black/6 dark:divide-white/8">
                {docs.map((doc) => {
                  const isCad = CAD_EXTENSIONS.has(doc.file_extension.toLowerCase());
                  const isPdf = doc.file_extension.toLowerCase() === 'pdf';
                  return (
                    <div
                      key={doc.id}
                      className="py-4 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="flex items-start gap-3.5 min-w-0">
                        <div className="w-10 h-10 rounded-2xl bg-black/6 dark:bg-white/10 flex items-center justify-center shrink-0">
                          {isCad ? <Box className="w-5 h-5 text-blue-500" /> : <FileText className="w-5 h-5" />}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-sm font-semibold">
                              {lang === 'zh' && doc.title_zh ? doc.title_zh : doc.title}
                            </span>
                            <span className="px-2 py-0.5 rounded-full bg-black/6 dark:bg-white/10 text-[12px] font-semibold uppercase">
                              .{doc.file_extension || 'file'}
                            </span>
                          </div>
                          <div className="text-xs text-neutral-600 dark:text-neutral-200 mt-0.5 truncate">
                            {doc.file_name} · {formatBytes(doc.file_size_bytes)} ·{' '}
                            {new Date(doc.created_at).toLocaleString()}
                          </div>
                          {doc.change_notes && (
                            <p className="text-xs text-neutral-700 dark:text-neutral-200 mt-1">
                              {doc.change_notes}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {isPdf && (
                          <button
                            onClick={() => handleOpen(doc, 'preview')}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-blue-500/15 text-blue-500 hover:bg-blue-500/25 text-xs font-semibold cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>{t.vault.previewWatermarked}</span>
                          </button>
                        )}
                        <button
                          onClick={() => handleOpen(doc, 'download')}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-black/6 dark:bg-white/10 hover:bg-black/10 dark:hover:bg-white/15 text-xs font-medium cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>{t.vault.downloadSigned}</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {showUpload && (
        <DocumentUploadModal
          module="engineering"
          subsection={tab}
          accept=".pdf,.step,.stp,.iges,.igs,.sldprt,.sldasm,.zip"
          notifyEvent="technical_drawing_uploaded"
          onClose={() => setShowUpload(false)}
          onUploaded={() => loadEngineeringDocs(tab)}
        />
      )}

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
