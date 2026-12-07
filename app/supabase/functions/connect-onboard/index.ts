// Supabase Edge Function: connect-onboard
//
// Editor → Me → Get paid. Makes (or reuses) the editor's Stripe Connect account — Express
// behaviour, set with controller properties (Express Dashboard, Stripe collects the details,
// the platform pays Stripe's fees and covers losses), transfers only — and returns a one-time
// Account Link to Stripe's onboarding. Stripe only returns to https pages, so return_url and
// refresh_url go through connect-return, which forwards to the app (?result=done | refresh).
//
//   POST { returnUrl }  → { url }
//   POST { returnUrl, mode: "dashboard" } → { url }   Express Dashboard login (after onboarding)
//   Errors: { error, code: "signin" | "off" | "setup" | "failed" }
//
// Secrets: STRIPE_SECRET_KEY. Stripe: Connect must be activated (Dashboard → Connect → Get started).
// Deploy: app/deploy-functions.command

import { adminClient, caller, cors, json } from '../_shared/account.ts';
import { paymentsOn, returnVia, safeAppUrl, saveAccount, stripeClient } from '../_shared/stripe.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Use POST' }, 405);

  const user = await caller(req);
  if (!user) return json({ error: 'Not signed in', code: 'signin' }, 401);
  const admin = adminClient();
  const stripe = stripeClient();
  if (!admin || !stripe) return json({ error: 'Not set up', code: 'setup' }, 500);

  const body = await req.json().catch(() => ({}));
  const appUrl = safeAppUrl(body.returnUrl);

  const { data: row } = await admin.from('payout_accounts').select('stripe_account_id, details_submitted').eq('user_id', user.id).maybeSingle();

  try {
    if (body.mode === 'dashboard') {
      if (!row) return json({ error: 'Set up payouts first', code: 'failed' }, 409);
      const link = await stripe.accounts.createLoginLink(row.stripe_account_id);
      return json({ url: link.url });
    }

    if (!(await paymentsOn(admin))) return json({ error: 'Payments are off', code: 'off' }, 403);

    let accountId = row?.stripe_account_id as string | undefined;
    if (!accountId) {
      const acct = await stripe.accounts.create(
        {
          controller: {
            stripe_dashboard: { type: 'express' },
            fees: { payer: 'application' },
            losses: { payments: 'application' },
            requirement_collection: 'stripe',
          },
          capabilities: { transfers: { requested: true } },
          email: user.email ?? undefined,
          business_profile: { product_description: 'Video editing for creators on Duoreels' },
          metadata: { user_id: user.id },
        },
        { idempotencyKey: `connect-${user.id}` },
      );
      accountId = acct.id;
      const { error } = await admin.from('payout_accounts').insert({ user_id: user.id, stripe_account_id: acct.id });
      if (error) console.error('payout_accounts insert', error.code, error.message);
      await saveAccount(admin, acct);
    }

    const link = await stripe.accountLinks.create({
      account: accountId,
      type: 'account_onboarding',
      refresh_url: returnVia(appUrl, 'refresh'),
      return_url: returnVia(appUrl, 'done'),
    });
    return json({ url: link.url });
  } catch (e) {
    console.error('connect-onboard', (e as Error).message);
    return json({ error: 'Could not open Stripe', code: 'failed' }, 502);
  }
});
