// Supabase Edge Function: buy-plan
//
// Plans and packs, paid with Stripe Checkout. Prices are made inline (price_data) on fixed
// Stripe products this function creates the first time (duoreels_vip, …), so nothing has to
// be set up in the Stripe Dashboard. Only stripe-webhook grants what was bought.
//
//   product         what                         price          gives (webhook)
//   vip             Creator VIP, monthly         $7.99 / mo     profiles.plan = vip, 30 AI credits a month
//   svip            Studio SVIP, monthly         $19.99 / mo    profiles.plan = svip (AI unlimited)
//   ed_vip          Editor VIP, monthly          $29 / mo       editor_pages.plan = vip
//   ed_svip         Editor SVIP, monthly         $99 / mo       editor_pages.plan = svip
//   ed_top          Top for 7 days, once         $9.99          editor_pages.top_until = +7 days
//   credits_50      50 AI credits, once          $4.99          profiles.ai_credits + 50
//
// Plans start with 7 days free the first time. Already on a plan of the same kind (creator or
// editor)? Switching moves the same subscription to the new price (no second subscription).
//
//   POST { product, returnUrl } → { url } (open it)  |  { switched: true }
//   Errors: { error, code: "signin" | "off" | "setup" | "bad" | "same" | "failed" }
//
// Secrets: STRIPE_SECRET_KEY. Deploy: app/deploy-functions.command
// App Store: if the app ever ships there, VIP/SVIP and AI credits must move to Apple In-App
// Purchase (see app/README.md).

import type Stripe from 'npm:stripe@23';

import { adminClient, caller, cors, json } from '../_shared/account.ts';
import { customerFor, paymentsOn, returnVia, safeAppUrl, stripeClient } from '../_shared/stripe.ts';

type Plan = 'vip' | 'svip' | 'ed_vip' | 'ed_svip';
type Pack = 'ed_top' | 'credits_50';

const PLANS: Record<Plan, { name: string; cents: number; family: 'creator' | 'editor' }> = {
  vip: { name: 'Duoreels VIP · Creator', cents: 799, family: 'creator' },
  svip: { name: 'Duoreels SVIP · Studio', cents: 1999, family: 'creator' },
  ed_vip: { name: 'Duoreels Editor VIP', cents: 2900, family: 'editor' },
  ed_svip: { name: 'Duoreels Editor SVIP', cents: 9900, family: 'editor' },
};
const PACKS: Record<Pack, { name: string; cents: number }> = {
  ed_top: { name: 'Duoreels · Top for 7 days', cents: 999 },
  credits_50: { name: 'Duoreels · 50 AI credits', cents: 499 },
};
const TRIAL_DAYS = 7;

/** A fixed product per plan/pack (made once, found by its id after that). */
async function product(stripe: Stripe, key: string, name: string) {
  const id = `duoreels_${key}`;
  try {
    return (await stripe.products.retrieve(id)).id;
  } catch {
    try {
      return (await stripe.products.create({ id, name })).id;
    } catch {
      return (await stripe.products.retrieve(id)).id; // made at the same moment by another call
    }
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Use POST' }, 405);

  const user = await caller(req);
  if (!user) return json({ error: 'Not signed in', code: 'signin' }, 401);
  const admin = adminClient();
  const stripe = stripeClient();
  if (!admin || !stripe) return json({ error: 'Not set up', code: 'setup' }, 500);
  if (!(await paymentsOn(admin))) return json({ error: 'Payments are off', code: 'off' }, 403);

  const body = await req.json().catch(() => ({}));
  const key = String(body.product ?? '');
  const appUrl = safeAppUrl(body.returnUrl);
  const isPlan = key in PLANS;
  if (!isPlan && !(key in PACKS)) return json({ error: 'Unknown product', code: 'bad' }, 400);

  try {
    const customer = await customerFor(admin, stripe, user);

    if (isPlan) {
      const plan = PLANS[key as Plan];
      const prod = await product(stripe, key, plan.name);
      const priceData = { currency: 'usd', unit_amount: plan.cents, recurring: { interval: 'month' as const }, product: prod };

      // Already on a plan of this kind: move that subscription to the new price.
      const family = (Object.keys(PLANS) as Plan[]).filter((k) => PLANS[k].family === plan.family);
      const { data: subs } = await admin
        .from('subscriptions')
        .select('id, product, status')
        .eq('user_id', user.id)
        .in('product', family)
        .in('status', ['active', 'trialing', 'past_due']);
      const current = subs?.[0];
      if (current) {
        if (current.product === key) return json({ error: 'Already on this plan', code: 'same' }, 409);
        const sub = await stripe.subscriptions.retrieve(current.id);
        const item = sub.items.data[0];
        await stripe.subscriptions.update(current.id, {
          items: [{ id: item.id, price_data: priceData }],
          proration_behavior: 'create_prorations',
          cancel_at_period_end: false,
          metadata: { kind: 'plan', product: key, user_id: user.id },
        });
        return json({ switched: true });
      }

      const { count } = await admin.from('subscriptions').select('id', { count: 'exact', head: true }).eq('user_id', user.id).in('product', family);
      const session = await stripe.checkout.sessions.create({
        mode: 'subscription',
        customer,
        client_reference_id: user.id,
        line_items: [{ quantity: 1, price_data: priceData }],
        subscription_data: {
          ...(count ? {} : { trial_period_days: TRIAL_DAYS }),
          metadata: { kind: 'plan', product: key, user_id: user.id },
        },
        metadata: { kind: 'plan', product: key, user_id: user.id },
        success_url: returnVia(appUrl, 'plan'),
        cancel_url: returnVia(appUrl, 'cancel'),
      });
      return json({ url: session.url });
    }

    const pack = PACKS[key as Pack];
    const prod = await product(stripe, key, pack.name);
    const { data: row, error } = await admin
      .from('purchases')
      .insert({ user_id: user.id, product: key, amount_cents: pack.cents, currency: 'usd', status: 'pending' })
      .select('id')
      .single();
    if (error || !row) {
      console.error('purchases insert', error?.code, error?.message);
      return json({ error: 'Not set up', code: 'setup' }, 500);
    }
    const session = await stripe.checkout.sessions.create({
      mode: 'payment',
      customer,
      client_reference_id: row.id,
      line_items: [{ quantity: 1, price_data: { currency: 'usd', unit_amount: pack.cents, product: prod } }],
      payment_intent_data: { metadata: { kind: 'pack', product: key, purchase_id: row.id, user_id: user.id } },
      metadata: { kind: 'pack', product: key, purchase_id: row.id, user_id: user.id },
      success_url: returnVia(appUrl, 'credits'),
      cancel_url: returnVia(appUrl, 'cancel'),
    });
    await admin.from('purchases').update({ stripe_checkout_id: session.id }).eq('id', row.id);
    return json({ url: session.url });
  } catch (e) {
    console.error('buy-plan', key, (e as Error).message);
    return json({ error: 'Could not start the payment', code: 'failed' }, 502);
  }
});
