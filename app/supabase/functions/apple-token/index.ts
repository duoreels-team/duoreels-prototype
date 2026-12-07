// Supabase Edge Function: apple-token
//
// Right after Sign in with Apple the app sends the one-time authorization code here:
//   { code }  → { ok: true } | { ok: false, skipped: "setup" | "exchange" | "mismatch" }
// We swap it at Apple (https://appleid.apple.com/auth/token) for a refresh token and keep that in
// private.apple_tokens (public.save_apple_token, 022), so Delete account can revoke it at Apple
// (delete-account, 021). Best effort: the app never waits on it or shows an error.
//
// In Expo Go the code belongs to Expo Go's bundle id (host.exp.Exponent), not ours, so Apple
// refuses it there ("invalid_client" / "invalid_grant"). That's expected; it works in the real app.
//
// Secrets (Supabase → Edge Functions → Secrets), same as delete-account:
//   APPLE_TEAM_ID, APPLE_KEY_ID, APPLE_PRIVATE_KEY (the .p8 contents), APPLE_CLIENT_ID (= app.duoreels).

import { importPKCS8, SignJWT } from 'npm:jose@5';

import { adminClient, caller, cors, json } from '../_shared/account.ts';

const log = (detail: string) => console.log(`[apple-token] ${detail}`);

/** Apple's client_secret: an ES256 JWT signed with the Sign in with Apple key. */
async function clientSecret(team: string, keyId: string, pem: string, clientId: string) {
  const key = await importPKCS8(pem.replace(/\\n/g, '\n'), 'ES256');
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({})
    .setProtectedHeader({ alg: 'ES256', kid: keyId })
    .setIssuer(team)
    .setIssuedAt(now)
    .setExpirationTime(now + 300)
    .setAudience('https://appleid.apple.com')
    .setSubject(clientId)
    .sign(key);
}

/** The "sub" inside Apple's id_token (straight from Apple over TLS, so just read it). */
function subOf(idToken: string | undefined) {
  try {
    const part = idToken?.split('.')[1];
    if (!part) return null;
    const pad = part.replace(/-/g, '+').replace(/_/g, '/');
    return (JSON.parse(atob(pad + '='.repeat((4 - (pad.length % 4)) % 4))) as { sub?: string }).sub ?? null;
  } catch {
    return null;
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Use POST' }, 405);

  const user = await caller(req);
  if (!user) return json({ error: 'Not signed in', code: 'signin' }, 401);

  const team = Deno.env.get('APPLE_TEAM_ID');
  const keyId = Deno.env.get('APPLE_KEY_ID');
  const pem = Deno.env.get('APPLE_PRIVATE_KEY');
  const clientId = Deno.env.get('APPLE_CLIENT_ID');
  const admin = adminClient();
  if (!team || !keyId || !pem || !clientId || !admin) {
    log('skipped (Apple not set up)');
    return json({ ok: false, skipped: 'setup' });
  }

  let code = '';
  try {
    code = String(((await req.json()) as { code?: unknown }).code ?? '');
  } catch {
    /* empty body */
  }
  if (!code || code.length > 2000) return json({ error: 'No code', code: 'bad' }, 400);

  try {
    const res = await fetch('https://appleid.apple.com/auth/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: await clientSecret(team, keyId, pem, clientId),
        code,
        grant_type: 'authorization_code',
      }),
    });
    const out = (await res.json().catch(() => ({}))) as { refresh_token?: string; id_token?: string; error?: string };
    if (!res.ok || !out.refresh_token) {
      log(`exchange failed ${res.status} ${out.error ?? ''}`); // Expo Go: expected
      return json({ ok: false, skipped: 'exchange' });
    }

    // The code must be for this person's own Apple account.
    const sub = subOf(out.id_token);
    const mine = (user.identities ?? []).some((i) => i.provider === 'apple' && (i.id === sub || (i.identity_data as { sub?: string } | undefined)?.sub === sub));
    if (!sub || !mine) {
      log('skipped (not this account)');
      return json({ ok: false, skipped: 'mismatch' });
    }

    const { error } = await admin.rpc('save_apple_token', { p_uid: user.id, p_token: out.refresh_token });
    if (error) {
      log(`save failed ${error.code ?? ''}`);
      return json({ ok: false, skipped: 'setup' });
    }
    log('saved');
    return json({ ok: true });
  } catch (e) {
    log(`failed ${(e as Error).name}`);
    return json({ ok: false, skipped: 'exchange' });
  }
});
