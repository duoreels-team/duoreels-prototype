// Supabase Edge Function: delete-account
//
// Deletes the signed-in person's account for good (Apple guideline 5.1.1(v)).
// The app asks for a fresh email code first, then calls this with the person's own token.
//
//   POST {}  → { ok: true }
//   Errors:  { error, code: "signin" | "demo" | "setup" | "failed" }
//
// Steps (each logged by name, never with tokens; each tolerant so one missing table can't block):
//   1. prepare     public.delete_account_prepare (021): refuses the demo account (403 "demo"),
//                  clears invites sent to their email, lets go of storage owners.
//   2. files       every file under their own projects in project-files, and their photos in avatars.
//   3. projects    projects they own (versions, notes, footage, members go with them).
//   4. dms         messages they sent (and received: the chat can't stay half there).
//   5. editor page, push tokens (part 5). Payment records are kept (names emptied, 023).
//   6. stripe      closeStripeAccount(): marks their payout account to close and rejects it in
//                  Stripe when it holds no money. Before step 2, settleMoney() refunds held
//                  payments on their projects and cancels their plans.
//   7. apple       revokes their Sign in with Apple token, if Apple is set up (part 2).
//   8. auth        auth.admin.deleteUser — the profile trigger (021) turns their name on other
//                  people's projects into "Deleted user".
//
// Secrets (Supabase → Edge Functions → Secrets), all optional: STRIPE_SECRET_KEY (part 3), and for Apple:
//   APPLE_TEAM_ID, APPLE_KEY_ID, APPLE_PRIVATE_KEY (the .p8 contents), APPLE_CLIENT_ID.
// Deploy: app/deploy-functions.command

import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { importPKCS8, SignJWT } from 'npm:jose@5';

import { adminClient, caller, cors, json, missing, walk } from '../_shared/account.ts';
import { refundPayment, stripeClient, type PaymentRow } from '../_shared/stripe.ts';

const log = (step: string, detail = 'ok') => console.log(`[delete-account] ${step}: ${detail}`);

/** Run one step; a missing table (a later part's migration) is fine, other errors are logged. */
async function step(name: string, run: () => Promise<{ error?: { code?: string; message?: string } | null } | void>) {
  try {
    const r = await run();
    const error = r && 'error' in r ? r.error : null;
    if (error && missing(error)) log(name, 'skipped (not set up yet)');
    else if (error) log(name, `failed ${error.code ?? ''} ${error.message ?? ''}`);
    else log(name);
  } catch (e) {
    log(name, `failed ${(e as Error).message}`);
  }
}

/**
 * Stripe Connect payout account (023): marked close_requested; if it holds no money it is
 * also rejected in Stripe right away (so it can't be used again). With money still on it, it
 * stays open (marked) so the editor's last payout can arrive; the team closes it later.
 */
export async function closeStripeAccount(admin: SupabaseClient, userId: string) {
  const { data, error } = await admin
    .from('payout_accounts')
    .update({ close_requested: true, updated_at: new Date().toISOString() })
    .eq('user_id', userId)
    .select('stripe_account_id');
  if (error) return { error };
  const stripe = stripeClient();
  for (const row of data ?? []) {
    if (!stripe) break;
    try {
      const bal = await stripe.balance.retrieve({}, { stripeAccount: row.stripe_account_id });
      const left = [...(bal.available ?? []), ...(bal.pending ?? [])].reduce((s, x) => s + Math.abs(x.amount), 0);
      if (left > 0) {
        log('stripe', 'payout account kept open (money still on it), marked to close');
        continue;
      }
      await stripe.accounts.reject(row.stripe_account_id, { reason: 'other' });
      await admin.from('payout_accounts').update({ closed_at: new Date().toISOString() }).eq('stripe_account_id', row.stripe_account_id);
      log('stripe', 'payout account closed');
    } catch (e) {
      log('stripe', `close failed ${(e as Error).message}`);
    }
  }
  return { error: null };
}

/**
 * Money and plans (023), before the projects go: held project payments are refunded to the
 * creator (the work can't be finished now — whether they paid or were the editor), and live
 * subscriptions are cancelled so nobody is charged again. Payment rows are kept as records;
 * their link to this person is emptied by the database (on delete set null).
 */
async function settleMoney(admin: SupabaseClient, uid: string) {
  const stripe = stripeClient();
  if (!stripe) return 'skipped (Stripe not set up)';
  const { data: held, error } = await admin.from('payments').select('*').eq('status', 'paid').or(`user_id.eq.${uid},editor_id.eq.${uid}`);
  if (error) return missing(error) ? 'skipped (not set up yet)' : `failed ${error.code ?? ''}`;
  let refunded = 0;
  for (const pay of (held ?? []) as PaymentRow[]) if (await refundPayment(admin, stripe, pay, 'account deleted')) refunded++;
  const { data: subs } = await admin.from('subscriptions').select('id').eq('user_id', uid).in('status', ['active', 'trialing', 'past_due', 'incomplete']);
  let cancelled = 0;
  for (const s of subs ?? []) {
    try {
      await stripe.subscriptions.cancel(s.id);
      cancelled++;
    } catch (e) {
      log('subscriptions', `cancel failed ${(e as Error).message}`);
    }
  }
  return `${refunded} held payment(s) refunded, ${cancelled} plan(s) cancelled`;
}

/** Sign in with Apple: revoke the refresh token so the app disappears from their Apple ID. */
async function revokeApple(admin: SupabaseClient, userId: string) {
  const team = Deno.env.get('APPLE_TEAM_ID');
  const keyId = Deno.env.get('APPLE_KEY_ID');
  const pem = Deno.env.get('APPLE_PRIVATE_KEY');
  const clientId = Deno.env.get('APPLE_CLIENT_ID');
  if (!team || !keyId || !pem || !clientId) return 'skipped (Apple not set up)';

  const { data: token, error } = await admin.rpc('delete_account_apple_token', { p_uid: userId });
  if (error) return missing(error) ? 'skipped (not set up yet)' : `failed ${error.code ?? ''}`;
  if (!token) return 'skipped (no Apple token)';

  const key = await importPKCS8(pem.replace(/\\n/g, '\n'), 'ES256');
  const now = Math.floor(Date.now() / 1000);
  const secret = await new SignJWT({})
    .setProtectedHeader({ alg: 'ES256', kid: keyId })
    .setIssuer(team)
    .setIssuedAt(now)
    .setExpirationTime(now + 300)
    .setAudience('https://appleid.apple.com')
    .setSubject(clientId)
    .sign(key);
  const res = await fetch('https://appleid.apple.com/auth/revoke', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: clientId, client_secret: secret, token: String(token), token_type_hint: 'refresh_token' }),
  });
  return res.ok ? 'ok' : `failed ${res.status}`;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Use POST' }, 405);

  const user = await caller(req);
  if (!user) return json({ error: 'Not signed in', code: 'signin' }, 401);
  const admin = adminClient();
  if (!admin) return json({ error: 'Not set up', code: 'setup' }, 500);
  const uid = user.id;

  // 1. prepare (and the demo check). Without 021 nothing is deleted.
  const prep = await admin.rpc('delete_account_prepare', { p_uid: uid });
  if (prep.error) {
    log('prepare', `failed ${prep.error.code ?? ''} ${prep.error.message ?? ''}`);
    return json({ error: 'Not set up', code: 'setup' }, 500);
  }
  if ((prep.data as { ok?: boolean; code?: string })?.code === 'demo') {
    log('prepare', 'refused (demo account)');
    return json({ error: "The demo account can't be deleted.", code: 'demo' }, 403);
  }
  log('prepare');

  // 2a. money: refund what's held for their projects, cancel their plans (023).
  try {
    log('money', await settleMoney(admin, uid));
  } catch (e) {
    log('money', `failed ${(e as Error).message}`);
  }

  // 2. files: everything under the projects they own, and their own photos.
  const { data: owned } = await admin.from('projects').select('id').eq('owner_id', uid);
  const projectIds = (owned ?? []).map((p: { id: string }) => p.id);
  await step('files', async () => {
    const paths: string[] = [];
    for (const id of projectIds) paths.push(...(await walk(admin, 'project-files', id)));
    for (let i = 0; i < paths.length; i += 100) {
      const { error } = await admin.storage.from('project-files').remove(paths.slice(i, i + 100));
      if (error) return { error };
    }
    log('files', `${paths.length} removed`);
  });
  await step('photos', async () => {
    const paths = await walk(admin, 'avatars', uid);
    if (paths.length) return await admin.storage.from('avatars').remove(paths);
  });

  // 3–5. rows they own (most would also go with the login; deleted here so each step is logged).
  await step('projects', async () => (projectIds.length ? await admin.from('projects').delete().in('id', projectIds) : undefined));
  await step('dms', async () => await admin.from('dms').delete().or(`sender_id.eq.${uid},recipient_id.eq.${uid}`));
  await step('editor page', async () => await admin.from('editor_pages').delete().eq('owner_id', uid));
  await step('push tokens', async () => await admin.from('push_tokens').delete().eq('user_id', uid));
  // Payment rows stay as records (023: user_id / editor_id are emptied when the login goes).

  // 6–7. outside services.
  await step('stripe', async () => await closeStripeAccount(admin, uid));
  try {
    log('apple', await revokeApple(admin, uid));
  } catch (e) {
    log('apple', `failed ${(e as Error).name}`);
  }

  // 8. the login itself (the profile and everything left cascades; 021 renames them on others' work).
  const { error } = await admin.auth.admin.deleteUser(uid);
  if (error) {
    log('auth', `failed ${error.status ?? ''} ${error.message}`);
    return json({ error: 'Could not delete the account', code: 'failed' }, 500);
  }
  log('auth');
  return json({ ok: true });
});
