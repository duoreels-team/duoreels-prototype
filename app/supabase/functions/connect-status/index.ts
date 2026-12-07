// Supabase Edge Function: connect-status
//
// The editor's payouts, straight from Stripe: account state (refreshed into payout_accounts),
// available and pending balance, and the last payouts to their bank.
//
//   POST {} → { account: null }   (never started)
//          → { account: { ready, details_submitted, payouts_enabled, transfers_active },
//              balance: { available, pending, currency },   // cents
//              payouts: [{ id, amount, currency, status, arrival_date, created }] }
//   Errors: { error, code: "signin" | "setup" | "failed" }
//
// Secrets: STRIPE_SECRET_KEY. Deploy: app/deploy-functions.command

import { adminClient, caller, cors, json } from '../_shared/account.ts';
import { freshAccount, stripeClient } from '../_shared/stripe.ts';

const sum = (list: { amount: number; currency: string }[] | undefined, cur: string) =>
  (list ?? []).filter((x) => x.currency === cur).reduce((s, x) => s + x.amount, 0);

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Use POST' }, 405);

  const user = await caller(req);
  if (!user) return json({ error: 'Not signed in', code: 'signin' }, 401);
  const admin = adminClient();
  const stripe = stripeClient();
  if (!admin || !stripe) return json({ error: 'Not set up', code: 'setup' }, 500);

  const acct = await freshAccount(admin, stripe, user.id);
  if (!acct) return json({ account: null });

  const account = {
    ready: acct.details_submitted && acct.transfers_active && acct.payouts_enabled,
    details_submitted: acct.details_submitted,
    payouts_enabled: acct.payouts_enabled,
    transfers_active: acct.transfers_active,
  };
  try {
    const opts = { stripeAccount: acct.stripe_account_id };
    const [bal, payouts] = await Promise.all([stripe.balance.retrieve({}, opts), stripe.payouts.list({ limit: 20 }, opts)]);
    const currency = bal.available?.[0]?.currency ?? bal.pending?.[0]?.currency ?? 'usd';
    return json({
      account,
      balance: { available: sum(bal.available, currency), pending: sum(bal.pending, currency), currency },
      payouts: payouts.data.map((p) => ({ id: p.id, amount: p.amount, currency: p.currency, status: p.status, arrival_date: p.arrival_date, created: p.created })),
    });
  } catch (e) {
    console.error('connect-status', (e as Error).message);
    return json({ account, balance: null, payouts: [] });
  }
});
