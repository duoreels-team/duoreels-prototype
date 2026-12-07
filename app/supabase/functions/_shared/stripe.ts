// Shared by the payment Edge Functions: the Stripe client, the Duoreels fee, the
// "payments are switched on" check, return links into the app, and the money moves
// (release to the editor, refund to the creator) that more than one function makes.
//
// Secrets (Supabase → Edge Functions → Secrets): STRIPE_SECRET_KEY (sk_test_… or sk_live_…).
// Optional: APP_WEB_ORIGINS — comma-separated https origins of the web app allowed as return
// links (phones always come back through duoreels:// or Expo Go's exp://).

import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import Stripe from 'npm:stripe@23';

/**
 * Duoreels service fee, in percent of the project price, paid by the creator ON TOP of the
 * price (the app has always shown "Service fee 5%"). The editor gets the full price.
 * Must match DUOREELS_FEE_PCT in app/src/lib/payments.ts.
 */
export const DUOREELS_FEE_PCT = 5;
export const feeCents = (priceCents: number) => Math.round((priceCents * DUOREELS_FEE_PCT) / 100);

/** Payments to the editor are released automatically this long after the newest version. */
export const AUTO_RELEASE_DAYS = 7;

export function stripeClient(): Stripe | null {
  const key = Deno.env.get('STRIPE_SECRET_KEY');
  if (!key) return null;
  return new Stripe(key, { httpClient: Stripe.createFetchHttpClient(), maxNetworkRetries: 2 });
}

export const cryptoProvider = Stripe.createSubtleCryptoProvider();

/** Is the payments_enabled switch on (public.app_config, 023)? */
export async function paymentsOn(admin: SupabaseClient) {
  const { data, error } = await admin.rpc('payments_enabled');
  if (error) console.error('payments_enabled', error.code, error.message);
  return data === true;
}

const FUNCTIONS = () => `${Deno.env.get('SUPABASE_URL')}/functions/v1`;

/** Where the app may ask to be sent back to: its own scheme, Expo Go, local web, listed origins. */
export function safeAppUrl(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length > 500) return null;
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (['duoreels:', 'exp:', 'exps:'].includes(u.protocol)) return raw;
  if ((u.protocol === 'http:' || u.protocol === 'https:') && ['localhost', '127.0.0.1'].includes(u.hostname)) return raw;
  const allowed = (Deno.env.get('APP_WEB_ORIGINS') ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  if (u.protocol === 'https:' && allowed.includes(u.origin)) return raw;
  return null;
}

/**
 * Stripe only sends people back to https pages, so every return goes through the
 * connect-return function, which forwards to the app link (with ?result=…).
 */
export function returnVia(appUrl: string | null, result: string) {
  const to = appUrl ?? 'duoreels://pay-return';
  return `${FUNCTIONS()}/connect-return?result=${encodeURIComponent(result)}&to=${encodeURIComponent(to)}`;
}

/** The person's Stripe customer (made the first time). */
export async function customerFor(admin: SupabaseClient, stripe: Stripe, user: { id: string; email?: string | null }) {
  const { data } = await admin.from('stripe_customers').select('stripe_customer_id').eq('user_id', user.id).maybeSingle();
  if (data?.stripe_customer_id) return data.stripe_customer_id as string;
  const c = await stripe.customers.create(
    { email: user.email ?? undefined, metadata: { user_id: user.id } },
    { idempotencyKey: `customer-${user.id}` },
  );
  await admin.from('stripe_customers').upsert({ user_id: user.id, stripe_customer_id: c.id });
  return c.id;
}

/* ---------- payout accounts ---------- */

export type PayoutRow = {
  id: string;
  user_id: string | null;
  stripe_account_id: string;
  charges_enabled: boolean;
  payouts_enabled: boolean;
  transfers_active: boolean;
  details_submitted: boolean;
  close_requested: boolean;
};

/** Copy a Stripe account's state onto payout_accounts. */
export async function saveAccount(admin: SupabaseClient, acct: Stripe.Account) {
  const fields = {
    charges_enabled: !!acct.charges_enabled,
    payouts_enabled: !!acct.payouts_enabled,
    transfers_active: acct.capabilities?.transfers === 'active',
    details_submitted: !!acct.details_submitted,
    updated_at: new Date().toISOString(),
  };
  const { data } = await admin.from('payout_accounts').update(fields).eq('stripe_account_id', acct.id).select('*').maybeSingle();
  return data as PayoutRow | null;
}

/** The editor's payout account, refreshed from Stripe (null if they never started). */
export async function freshAccount(admin: SupabaseClient, stripe: Stripe, userId: string) {
  const { data } = await admin.from('payout_accounts').select('*').eq('user_id', userId).maybeSingle();
  const row = data as PayoutRow | null;
  if (!row) return null;
  try {
    return (await saveAccount(admin, await stripe.accounts.retrieve(row.stripe_account_id))) ?? row;
  } catch (e) {
    console.error('accounts.retrieve', (e as Error).message);
    return row;
  }
}

/* ---------- activity rows both people see ---------- */

export async function tellBoth(admin: SupabaseClient, pay: PaymentRow, row: { by: string | null; title: string; body: string; tag?: string; tone?: string }) {
  if (!pay.project_id || !pay.user_id) return;
  const { error } = await admin.from('activity').insert({
    owner_id: pay.user_id,
    project_id: pay.project_id,
    by_key: row.by ?? pay.user_id,
    title: row.title,
    body: row.body,
    tag: row.tag ?? null,
    tag_tone: row.tone ?? 'grey',
    action: 'review',
    unread: true,
    audience: 'members',
  });
  if (error) console.error('activity', error.code, error.message);
}

export const usd = (cents: number) => `$${(cents / 100).toFixed(cents % 100 ? 2 : 0)}`;

/* ---------- release and refund ---------- */

export type PaymentRow = {
  id: string;
  project_id: string | null;
  project_name: string;
  user_id: string | null;
  editor_id: string | null;
  amount_cents: number;
  fee_cents: number;
  currency: string;
  status: 'pending' | 'paid' | 'released' | 'refunded' | 'disputed' | 'failed';
  release_error: string | null;
  stripe_checkout_id: string | null;
  stripe_payment_intent: string | null;
  stripe_charge_id: string | null;
  stripe_transfer_id: string | null;
};

export type ReleaseResult = 'released' | 'waiting' | 'not_held' | 'failed';

/**
 * Send a held payment to the editor: a transfer of the project price (the charge minus the
 * Duoreels fee) to their Connect account, tied to the charge (source_transaction) so it never
 * depends on the platform balance. The idempotency key makes a double tap send it once.
 * If the editor hasn't finished Stripe onboarding, it stays 'paid' (release_error
 * 'editor_not_ready') and release-due tries again every hour.
 */
export async function releasePayment(admin: SupabaseClient, stripe: Stripe, pay: PaymentRow): Promise<ReleaseResult> {
  if (pay.status !== 'paid' || !pay.stripe_charge_id || !pay.editor_id) return 'not_held';
  const acct = await freshAccount(admin, stripe, pay.editor_id);
  if (!acct || !acct.transfers_active || acct.close_requested) {
    if (pay.release_error !== 'editor_not_ready') {
      await admin.from('payments').update({ release_error: 'editor_not_ready', updated_at: new Date().toISOString() }).eq('id', pay.id);
    }
    return 'waiting';
  }
  try {
    const transfer = await stripe.transfers.create(
      {
        amount: pay.amount_cents,
        currency: pay.currency,
        destination: acct.stripe_account_id,
        source_transaction: pay.stripe_charge_id,
        ...(pay.project_id ? { transfer_group: pay.project_id } : {}),
        description: `Duoreels · ${pay.project_name}`.slice(0, 200),
        metadata: { payment_id: pay.id, project_id: pay.project_id ?? '' },
      },
      { idempotencyKey: `release-${pay.id}` },
    );
    const now = new Date().toISOString();
    const { data } = await admin
      .from('payments')
      .update({ status: 'released', stripe_transfer_id: transfer.id, released_at: now, release_error: null, updated_at: now })
      .eq('id', pay.id)
      .eq('status', 'paid')
      .select('id');
    if (data?.length) {
      await tellBoth(admin, pay, {
        by: pay.user_id,
        title: `${usd(pay.amount_cents)} sent to the editor`,
        body: `${pay.project_name} · payment released`,
        tag: 'PAID',
        tone: 'grey',
      });
    }
    return 'released';
  } catch (e) {
    console.error('transfers.create', pay.id, (e as Error).message);
    await admin.from('payments').update({ release_error: 'transfer_failed', updated_at: new Date().toISOString() }).eq('id', pay.id);
    return 'failed';
  }
}

/** Full refund of a held payment to the creator (Dispute, or the project going away). */
export async function refundPayment(admin: SupabaseClient, stripe: Stripe, pay: PaymentRow, reason: string): Promise<boolean> {
  if (pay.status !== 'paid' || !(pay.stripe_charge_id || pay.stripe_payment_intent)) return false;
  try {
    const refund = await stripe.refunds.create(
      {
        ...(pay.stripe_charge_id ? { charge: pay.stripe_charge_id } : { payment_intent: pay.stripe_payment_intent! }),
        reason: 'requested_by_customer',
        metadata: { payment_id: pay.id, why: reason },
      },
      { idempotencyKey: `refund-${pay.id}` },
    );
    const now = new Date().toISOString();
    await admin
      .from('payments')
      .update({ status: 'refunded', stripe_refund_id: refund.id, refunded_at: now, release_error: null, updated_at: now })
      .eq('id', pay.id)
      .in('status', ['paid', 'disputed']);
    return true;
  } catch (e) {
    console.error('refunds.create', pay.id, (e as Error).message);
    return false;
  }
}
