// Shared by delete-account and export-my-data: CORS, JSON answers, who is calling,
// and walking a storage folder.

import { createClient, type SupabaseClient, type User } from 'npm:@supabase/supabase-js@2';

export const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

export function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
}

/** The signed-in caller (checked with Supabase Auth), or null. */
export async function caller(req: Request): Promise<User | null> {
  const auth = req.headers.get('Authorization');
  if (!auth) return null;
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: auth } },
    auth: { persistSession: false },
  });
  const { data } = await db.auth.getUser(auth.replace(/^Bearer\s+/i, ''));
  return data?.user ?? null;
}

/** Service-role client: only inside Edge Functions, never in the app. */
export function adminClient(): SupabaseClient | null {
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!key) return null;
  return createClient(Deno.env.get('SUPABASE_URL')!, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

/** A table (or function) that a later migration creates and isn't there yet. */
export function missing(error: { code?: string; message?: string } | null | undefined) {
  if (!error) return false;
  return ['42P01', 'PGRST205', 'PGRST202', '42883'].includes(error.code ?? '') || /does not exist|schema cache/i.test(error.message ?? '');
}

/** Every file path under `prefix` in a bucket (storage list is one level at a time). */
export async function walk(admin: SupabaseClient, bucket: string, prefix: string, depth = 0): Promise<string[]> {
  if (depth > 6) return [];
  const out: string[] = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await admin.storage.from(bucket).list(prefix, { limit: 1000, offset });
    if (error || !data) break;
    for (const item of data) {
      const path = `${prefix}/${item.name}`;
      // Folders come back without an id.
      if (item.id === null) out.push(...(await walk(admin, bucket, path, depth + 1)));
      else out.push(path);
    }
    if (data.length < 1000) break;
  }
  return out;
}
