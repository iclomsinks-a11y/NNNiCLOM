import { handleOptions, jsonResponse } from '../_shared/cors.ts';
import { getAdminClient } from '../_shared/supabase.ts';

const SUBSECTION_TO_MODULE: Record<string, string> = {
  drafts: 'negotiation',
  signed_contract: 'negotiation',
  nnn_agreements: 'legal',
  ip_patents: 'legal',
  v1_0: 'engineering',
  v2_0: 'engineering',
  titanium_series: 'engineering',
};

Deno.serve(async (req: Request) => {
  const preflight = handleOptions(req);
  if (preflight) return preflight;

  if (req.method !== 'POST') {
    return jsonResponse(req, { ok: false, error: 'Método no permitido' }, 405);
  }

  try {
    const admin = getAdminClient();
    const ownerEmail = (Deno.env.get('OWNER_EMAIL') ?? 'iclomsinks@gmail.com').trim().toLowerCase();
    const body = await req.json();
    const action = String(body?.action ?? '');

    if (action === 'check_status') {
      const inviteToken = typeof body?.invite_token === 'string' ? body.invite_token.trim() : '';

      const { count } = await admin
        .from('profiles')
        .select('id', { count: 'exact', head: true })
        .eq('role', 'owner');

      let inviteInfo = null;
      if (inviteToken) {
        const { data: inv } = await admin
          .from('invitations')
          .select('email, full_name, company, role, status, expires_at')
          .eq('token', inviteToken)
          .maybeSingle();
        inviteInfo = inv;
      }

      return jsonResponse(req, {
        ok: true,
        owner_initialized: (count ?? 0) > 0,
        owner_email_hint: (count ?? 0) === 0 ? ownerEmail : null,
        invite: inviteInfo,
      });
    }

    if (action === 'register_with_invite') {
      const mode = String(body?.mode ?? 'invite');
      const email = String(body?.email ?? '').trim().toLowerCase();
      const password = String(body?.password ?? '');
      const fullName = String(body?.full_name ?? '').trim();
      const preferredLanguage = body?.preferred_language === 'zh' ? 'zh' : 'es';

      if (!email || password.length < 8) {
        return jsonResponse(req, { ok: false, error: 'Email válido y contraseña (mínimo 8 caracteres) obligatorios.' }, 400);
      }

      if (mode === 'owner_bootstrap') {
        if (email !== ownerEmail) {
          return jsonResponse(req, { ok: false, error: 'Email no autorizado para inicialización de Propietario.' }, 403);
        }

        const { count } = await admin
          .from('profiles')
          .select('id', { count: 'exact', head: true })
          .eq('role', 'owner');

        if ((count ?? 0) > 0) {
          return jsonResponse(req, { ok: false, error: 'El Propietario ya está inicializado. Inicia sesión.' }, 409);
        }

        const ownerName = fullName || 'Juan Antonio Abelló Jiménez';
        const { data: createdUser, error: authErr } = await admin.auth.admin.createUser({
          email,
          password,
          email_confirm: true,
          user_metadata: { full_name: ownerName },
        });

        if (authErr || !createdUser?.user) {
          return jsonResponse(req, { ok: false, error: authErr?.message ?? 'Error creando usuario propietario.' }, 400);
        }

        const { error: profErr } = await admin.from('profiles').insert({
          id: createdUser.user.id,
          email,
          full_name: ownerName,
          company: 'iCLOM',
          role: 'owner',
          preferred_language: preferredLanguage,
          preferred_voice: 'Kore',
          nda_accepted: true,
          nda_accepted_at: new Date().toISOString(),
          is_active: true,
        });

        if (profErr) {
          return jsonResponse(req, { ok: false, error: profErr.message }, 500);
        }

        return jsonResponse(req, { ok: true, role: 'owner' });
      }

      // Registro por token de invitación
      const inviteToken = String(body?.invite_token ?? '').trim();
      if (!inviteToken) {
        return jsonResponse(req, { ok: false, error: 'Se requiere token de invitación válido.' }, 400);
      }

      const { data: inv, error: invErr } = await admin
        .from('invitations')
        .select('*')
        .eq('token', inviteToken)
        .single();

      if (invErr || !inv) {
        return jsonResponse(req, { ok: false, error: 'Invitación no encontrada.' }, 404);
      }

      if (inv.status !== 'pending') {
        return jsonResponse(req, { ok: false, error: 'Esta invitación ya fue utilizada o revocada.' }, 400);
      }

      if (new Date(inv.expires_at).getTime() < Date.now()) {
        await admin.from('invitations').update({ status: 'expired' }).eq('id', inv.id);
        return jsonResponse(req, { ok: false, error: 'La invitación ha caducado.' }, 400);
      }

      if (inv.email.toLowerCase() !== email) {
        return jsonResponse(req, { ok: false, error: 'El email no coincide con la invitación.' }, 403);
      }

      const resolvedName = fullName || inv.full_name;
      const { data: createdUser, error: authErr } = await admin.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: { full_name: resolvedName },
      });

      if (authErr || !createdUser?.user) {
        return jsonResponse(req, { ok: false, error: authErr?.message ?? 'Error creando cuenta.' }, 400);
      }

      const { error: profErr } = await admin.from('profiles').insert({
        id: createdUser.user.id,
        email,
        full_name: resolvedName,
        company: inv.company || '',
        role: inv.role,
        preferred_language: preferredLanguage,
        preferred_voice: preferredLanguage === 'zh' ? 'Zephyr' : 'Kore',
        nda_accepted: inv.role === 'owner',
        invited_by: inv.invited_by,
        is_active: true,
      });

      if (profErr) {
        return jsonResponse(req, { ok: false, error: profErr.message }, 500);
      }

      if (Array.isArray(inv.default_folders) && inv.default_folders.length > 0) {
        const rows = inv.default_folders
          .filter((sub: string) => SUBSECTION_TO_MODULE[sub])
          .map((sub: string) => ({
            user_id: createdUser.user.id,
            module: SUBSECTION_TO_MODULE[sub],
            subsection: sub,
            can_read: true,
            can_upload: inv.role === 'partner' || inv.role === 'legal' || inv.role === 'engineer',
            can_delete: false,
            granted_by: inv.invited_by,
          }));
        if (rows.length > 0) {
          await admin.from('folder_permissions').upsert(rows, { onConflict: 'user_id,module,subsection' });
        }
      }

      await admin
        .from('invitations')
        .update({ status: 'accepted', accepted_at: new Date().toISOString() })
        .eq('id', inv.id);

      return jsonResponse(req, { ok: true, role: inv.role });
    }

    return jsonResponse(req, { ok: false, error: 'Acción inválida.' }, 400);
  } catch (err) {
    return jsonResponse(
      req,
      { ok: false, error: err instanceof Error ? err.message : 'Error en auth-onboarding' },
      500
    );
  }
});
