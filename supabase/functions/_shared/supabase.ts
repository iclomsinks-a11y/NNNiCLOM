import { createClient, type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

export interface ProfileRow {
  id: string;
  email: string;
  full_name: string;
  company: string;
  role: 'owner' | 'partner' | 'legal' | 'engineer';
  preferred_language: 'es' | 'en' | 'zh';
  preferred_voice: 'Kore' | 'Zephyr';
  nda_accepted: boolean;
  nda_accepted_at: string | null;
  is_active: boolean;
}

export function getAdminClient(): SupabaseClient {
  const url = Deno.env.get('SUPABASE_URL') ?? '';
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  if (!url || !serviceKey) {
    throw new Error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY');
  }
  return createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export async function requireAuthenticatedProfile(
  req: Request,
  admin: SupabaseClient
): Promise<{ userId: string; profile: ProfileRow }> {
  const authHeader = req.headers.get('authorization') ?? '';
  const token = authHeader.replace(/^Bearer\s+/i, '').trim();
  if (!token) {
    throw new ResponseError(401, 'No autorizado: falta token de sesión.');
  }

  const { data: userData, error: userErr } = await admin.auth.getUser(token);
  if (userErr || !userData?.user) {
    throw new ResponseError(401, 'Sesión inválida o expirada.');
  }

  const { data: profile, error: profErr } = await admin
    .from('profiles')
    .select('id, email, full_name, company, role, preferred_language, preferred_voice, nda_accepted, nda_accepted_at, is_active')
    .eq('id', userData.user.id)
    .single();

  if (profErr || !profile) {
    throw new ResponseError(403, 'Perfil de usuario no encontrado.');
  }

  if (!profile.is_active) {
    throw new ResponseError(403, 'Cuenta desactivada por el administrador.');
  }

  return { userId: userData.user.id, profile: profile as ProfileRow };
}

export class ResponseError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}
