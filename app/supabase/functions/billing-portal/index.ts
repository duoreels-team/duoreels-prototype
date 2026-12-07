// Supabase Edge Function: billing-portal
//
// Manage plan: opens Stripe's Billing Portal for the signed-in person (cancel the plan,
// change the card, see and download invoices). Cancelling there sends
// customer.subscription.updated / deleted to stripe-webhook, which puts the plan back to Free.
//
//   POST { returnUrl } → { url }
//   Errors: { error, code: "signin" | "setup" | "none" | "failed" }
//
// Stripe: Settings → Billing → Customer portal → save the default settings once (test and live).
// Secrets: STRIPE_SECRET_KEY. Deploy: app/deploy-functions.command

import { adminClient, caller, cors, json } from '../_shared/account.ts';
import { returnVia, safeAppUrl, stripeClient } from '../_shared/stripe.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Use POST' }, 405);

  const user = await caller(req);
  if (!user) return json({ error: 'Not signed in', code: 'signin' }, 401);
  const admin = adminClient();
  const stripe = stripeClient();
  if (!admin || !stripe) return json({ error: 'Not set up', code: 'setup' }, 500);

  const body = await req.json().catch(() => ({}));
  const { data } = await admin.from('stripe_customers').select('stripe_customer_id').eq('user_id', user.id).maybeSingle();
  if (!data?.stripe_customer_id) return json({ error: 'Nothing bought yet', code: 'none' }, 404);

  try {
    const session = await stripe.billingPortal.sessions.create({
      customer: data.stripe_customer_id,
      return_url: returnVia(safeAppUrl(body.returnUrl), 'plan'),
    });
    return json({ url: session.url });
  } catch (e) {
    console.error('billing-portal', (e as Error).message);
    return json({ error: 'Could not open billing', code: 'failed' }, 502);
  }
});
