import { handleOptions, jsonResponse } from '../_shared/cors.ts';
import { getAdminClient, requireAuthenticatedProfile, ResponseError } from '../_shared/supabase.ts';

const MODULE_BUCKET: Record<string, string> = {
  negotiation: 'vault-negotiation',
  legal: 'vault-legal',
  engineering: 'vault-engineering',
  rd: 'vault-rd',
};

Deno.serve(async (req: Request) => {
  const preflight = handleOptions(req);
  if (preflight) return preflight;

  if (req.method !== 'POST') {
    return jsonResponse(req, { ok: false, error: 'Método no permitido' }, 405);
  }

  try {
    const admin = getAdminClient();
    const { userId, profile } = await requireAuthenticatedProfile(req, admin);
    const body = await req.json();
    const action = String(body?.action ?? '');

    if (action === 'read_chat_audio') {
      const storagePath = String(body?.storage_path ?? '').trim();
      if (!storagePath || storagePath.includes('..')) {
        return jsonResponse(req, { ok: false, error: 'Ruta de audio inválida.' }, 400);
      }

      const channelSlug = storagePath.split('/')[0] ?? '';
      if (!['negociacion', 'legal', 'ingenieria'].includes(channelSlug)) {
        return jsonResponse(req, { ok: false, error: 'Canal de audio inválido.' }, 400);
      }

      const { data: chRow } = await admin
        .from('channels')
        .select('id')
        .eq('slug', channelSlug)
        .single();

      if (!chRow) {
        return jsonResponse(req, { ok: false, error: 'Canal no encontrado.' }, 404);
      }

      const { data: canChannel, error: chPermErr } = await admin.rpc('can_access_channel', {
        uid: userId,
        p_channel_id: chRow.id,
      });

      if (chPermErr || !canChannel) {
        return jsonResponse(req, { ok: false, error: 'Sin permiso para escuchar audios de este canal.' }, 403);
      }

      const { data, error } = await admin.storage
        .from('chat-audio')
        .createSignedUrl(storagePath, 600);

      if (error || !data?.signedUrl) {
        return jsonResponse(req, { ok: false, error: error?.message ?? 'No se pudo firmar audio.' }, 404);
      }
      return jsonResponse(req, { ok: true, signed_url: data.signedUrl });
    }

    if (action === 'upload_document') {
      const mod = String(body?.module ?? '');
      const sub = String(body?.subsection ?? '');
      const fileName = String(body?.file_name ?? 'archivo').replace(/[^a-zA-Z0-9._-]/g, '_');

      const bucket = MODULE_BUCKET[mod];
      if (!bucket) {
        return jsonResponse(req, { ok: false, error: 'Módulo inválido.' }, 400);
      }

      const { data: allowed, error: permErr } = await admin.rpc('has_folder_access', {
        uid: userId,
        mod,
        sub,
        need_write: true,
      });

      if (permErr || !allowed) {
        return jsonResponse(req, { ok: false, error: 'Sin permiso de subida en esta carpeta.' }, 403);
      }

      const storagePath = `${sub}/${Date.now()}_${crypto.randomUUID().slice(0, 8)}_${fileName}`;
      const { data: uploadData, error: uploadErr } = await admin.storage
        .from(bucket)
        .createSignedUploadUrl(storagePath);

      if (uploadErr || !uploadData) {
        return jsonResponse(req, { ok: false, error: uploadErr?.message ?? 'No se pudo generar URL de subida.' }, 500);
      }

      return jsonResponse(req, {
        ok: true,
        bucket,
        storage_path: storagePath,
        signed_url: uploadData.signedUrl,
        token: uploadData.token,
      });
    }

    if (action === 'read_document') {
      const docId = String(body?.document_id ?? '').trim();
      const mode = body?.mode === 'download' ? 'download_signed' : 'preview_watermarked';
      if (!docId) {
        return jsonResponse(req, { ok: false, error: 'Falta document_id.' }, 400);
      }

      const { data: doc, error: docErr } = await admin
        .from('documents')
        .select('id, module, subsection, file_name, mime_type, storage_bucket, storage_path')
        .eq('id', docId)
        .single();

      if (docErr || !doc) {
        return jsonResponse(req, { ok: false, error: 'Documento no encontrado.' }, 404);
      }

      const { data: canRead, error: readErr } = await admin.rpc('can_read_document', {
        uid: userId,
        doc_id: docId,
      });

      if (readErr || !canRead) {
        return jsonResponse(
          req,
          { ok: false, error: 'Acceso denegado: requiere firma NNN vigente o permiso explícito.' },
          403
        );
      }

      const nowIso = new Date().toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
      const watermarkStamp = `NNNiCLOM · ${profile.full_name} (${profile.email}) · ${nowIso}`;

      const { data: signed, error: signErr } = await admin.storage
        .from(doc.storage_bucket)
        .createSignedUrl(doc.storage_path, 300, {
          download: mode === 'download_signed' ? doc.file_name : undefined,
        });

      if (signErr || !signed?.signedUrl) {
        return jsonResponse(req, { ok: false, error: signErr?.message ?? 'Error al firmar archivo.' }, 500);
      }

      await admin.from('document_access_logs').insert({
        document_id: docId,
        user_id: userId,
        action: mode,
        watermark_stamp: watermarkStamp,
      });

      return jsonResponse(req, {
        ok: true,
        signed_url: signed.signedUrl,
        watermark: {
          stamp: watermarkStamp,
          user_name: profile.full_name,
          user_email: profile.email,
          timestamp_utc: nowIso,
        },
        document: {
          id: doc.id,
          file_name: doc.file_name,
          mime_type: doc.mime_type,
        },
      });
    }

    return jsonResponse(req, { ok: false, error: 'Acción no reconocida.' }, 400);
  } catch (err) {
    if (err instanceof ResponseError) {
      return jsonResponse(req, { ok: false, error: err.message }, err.status);
    }
    return jsonResponse(
      req,
      { ok: false, error: err instanceof Error ? err.message : 'Error interno en vault-signed-url' },
      500
    );
  }
});
