// Supabase Edge Function: verify-apple-purchase
//
// The iPhone app buys plans and AI credits with Apple In-App Purchase (expo-iap). The phone
// can't set its own plan (023 guards profiles.plan / ai_credits), so it sends the Apple
// transaction ids here. This function asks Apple's App Store Server API about each one
// (signed with our In-App Purchase key), and only then gives what was bought.
//
//   Apple product id                what               gives
//   app.duoreels.vip.monthly        Creator VIP        profiles.plan = vip (+30 AI credits a month)
//   app.duoreels.svip.monthly       Studio SVIP        profiles.plan = svip
//   app.duoreels.credits50          50 AI credits      profiles.ai_credits + 50 (once per transaction)
//
// Subscriptions are kept in public.subscriptions (id "apple:<originalTransactionId>") next to
// Stripe ones; a plan counts while its period hasn't ended. The app calls this with every
// purchase it still holds on launch (sync), so an ended plan goes back to Free.
//
//   POST { transactions: string[] } → { plan, credits }
//   Errors: { error, code: "signin" | "setup" | "bad" | "failed" }
//
// Secrets (Supabase → Edge Functions → Secrets):
//   APPLE_IAP_KEY_ID      the In-App Purchase key's id (App Store Connect → Users and Access → Integrations → In-App Purchase)
//   APPLE_IAP_ISSUER_ID   the Issuer ID shown on that page
//   APPLE_IAP_PRIVATE_KEY the .p8 file's text
// Deploy: app/deploy-functions.command

import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { importPKCS8, SignJWT } from 'npm:jose@5';

import { adminClient, caller, cors, json } from '../_shared/account.ts';

const BUNDLE_ID = 'app.duoreels';
const SUBS: Record<string, 'vip' | 'svip'> = {
  'app.duoreels.vip.monthly': 'vip',
  'app.duoreels.svip.monthly': 'svip',
};
const PACKS: Record<string, 'credits_50'> = {
  'app.duoreels.credits50': 'credits_50',
};
const PACK_CENTS: Record<'credits_50', number> = { credits_50: 499 };
const STRIPE_LIVE = ['active', 'trialing', 'past_due'];

type Tx = {
  transactionId: string;
  originalTransactionId: string;
  productId: string;
  bundleId: string;
  expiresDate?: number;
  revocationDate?: number;
  appAccountToken?: string;
  price?: number;
  currency?: string;
};

async function appleToken() {
  const keyId = Deno.env.get('APPLE_IAP_KEY_ID');
  const issuer = Deno.env.get('APPLE_IAP_ISSUER_ID');
  const pem = Deno.env.get('APPLE_IAP_PRIVATE_KEY');
  if (!keyId || !issuer || !pem) return null;
  const key = await importPKCS8(pem.replace(/\\n/g, '\n'), 'ES256');
  return new SignJWT({ bid: BUNDLE_ID })
    .setProtectedHeader({ alg: 'ES256', kid: keyId, typ: 'JWT' })
    .setIssuer(issuer)
    .setIssuedAt()
    .setExpirationTime('10m')
    .setAudience('appstoreconnect-v1')
    .sign(key);
}

/** The JWS payload Apple signed (we got it straight from Apple over TLS). */
function payload(jws: string): Tx {
  const part = jws.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
  return JSON.parse(atob(part + '='.repeat((4 - (part.length % 4)) % 4)));
}

/** One transaction from Apple: production first, then the sandbox (TestFlight). */
async function lookUp(token: string, id: string): Promise<Tx | null> {
  for (const host of ['api.storekit.itunes.apple.com', 'api.storekit-sandbox.itunes.apple.com']) {
    const res = await fetch(`https://${host}/inApps/v1/transactions/${encodeURIComponent(id)}`, { headers: { Authorization: `Bearer ${token}` } });
    if (res.status === 404) continue;
    if (!res.ok) throw new Error(`apple ${res.status}`);
    const body = (await res.json()) as { signedTransactionInfo?: string };
    return body.signedTransactionInfo ? payload(body.signedTransactionInfo) : null;
  }
  return null;
}

const now = () => new Date().toISOString();

/** Same rules as stripe-webhook applyPlans, plus Apple plans that haven't ended. */
async function applyPlans(db: SupabaseClient, uid: string) {
  const { data } = await db.from('subscriptions').select('id, product, status, current_period_end').eq('user_id', uid).order('updated_at', { ascending: false });
  const rows = (data ?? []) as { id: string; product: string; status: string; current_period_end: string | null }[];
  const live = rows.filter((x) =>
    x.id.startsWith('apple:') ? x.status === 'active' && !!x.current_period_end && new Date(x.current_period_end).getTime() > Date.now() : STRIPE_LIVE.includes(x.status),
  );
  const creator = live.find((x) => x.product === 'svip') ?? live.find((x) => x.product === 'vip');
  const { data: prof } = await db.from('profiles').select('plan, ai_credits').eq('id', uid).maybeSingle();
  const plan = creator?.product ?? 'free';
  await db.from('profiles').update({ plan, trial_ends_at: creator?.current_period_end ?? null }).eq('id', uid);
  if (plan === 'vip' && prof?.plan !== 'vip') await db.rpc('grant_ai_credits', { p_uid: uid, p_add: 0, p_at_least: 30 });
  return plan;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'POST only', code: 'bad' }, 405);
  const user = await caller(req);
  if (!user) return json({ error: 'Sign in again', code: 'signin' }, 401);
  const db = adminClient();
  const token = await appleToken();
  if (!db || !token) return json({ error: 'Purchases aren’t set up yet', code: 'setup' }, 503);

  let ids: string[] = [];
  try {
    const body = await req.json();
    ids = Array.isArray(body?.transactions) ? body.transactions.filter((x: unknown) => typeof x === 'string').slice(0, 50) : [];
  } catch {
    return json({ error: 'Bad request', code: 'bad' }, 400);
  }

  let credits = 0;
  try {
    for (const id of ids) {
      const tx = await lookUp(token, id);
      if (!tx || tx.bundleId !== BUNDLE_ID) continue;
      // Bought on this account (the app sends your account id as appAccountToken).
      if (tx.appAccountToken && tx.appAccountToken.toLowerCase() !== user.id.toLowerCase()) continue;

      const sub = SUBS[tx.productId];
      if (sub) {
        const rowId = `apple:${tx.originalTransactionId}`;
        const { data: other } = await db.from('subscriptions').select('user_id').eq('id', rowId).maybeSingle();
        if (other?.user_id && other.user_id !== user.id) continue; // someone else's Apple ID purchase
        await db.from('subscriptions').upsert({
          id: rowId,
          user_id: user.id,
          product: sub,
          status: tx.revocationDate ? 'canceled' : 'active',
          cancel_at_period_end: false,
          current_period_end: tx.expiresDate ? new Date(tx.expiresDate).toISOString() : null,
          updated_at: now(),
        });
        continue;
      }

      const pack = PACKS[tx.productId];
      if (pack && !tx.revocationDate) {
        // Once per Apple transaction: the unique id stops a second grant.
        const { data: added } = await db
          .from('purchases')
          .upsert(
            { user_id: user.id, product: pack, amount_cents: PACK_CENTS[pack], currency: (tx.currency ?? 'usd').toLowerCase(), status: 'paid', stripe_checkout_id: `apple:${tx.transactionId}`, paid_at: now() },
            { onConflict: 'stripe_checkout_id', ignoreDuplicates: true },
          )
          .select('id');
        if (added?.length) {
          await db.rpc('grant_ai_credits', { p_uid: user.id, p_add: 50, p_at_least: null });
          credits += 50;
        }
      }
    }
    const plan = await applyPlans(db, user.id);
    return json({ plan, credits });
  } catch (e) {
    console.error('[verify-apple-purchase]', e instanceof Error ? e.message : e);
    return json({ error: 'Couldn’t check with Apple · try again', code: 'failed' }, 502);
  }
});
