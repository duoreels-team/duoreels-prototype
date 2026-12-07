// Supabase Edge Function: stripe-webhook  (deploy with --no-verify-jwt)
//
// The ONLY place that marks payments paid, grants plans and credits, records refunds and
// disputes, and updates payout accounts. Every event is checked with its Stripe signature
// (constructEventAsync + Web Crypto) and handled once (public.stripe_events).
//
// Two Stripe event destinations point here (same URL, each with its own signing secret):
//   • "Your account"        → secret STRIPE_WEBHOOK_SECRET
//       checkout.session.completed, checkout.session.async_payment_succeeded,
//       checkout.session.async_payment_failed, checkout.session.expired,
//       payment_intent.payment_failed, charge.refunded, charge.dispute.created,
//       charge.dispute.closed, customer.subscription.created, customer.subscription.updated,
//       customer.subscription.deleted, invoice.paid, invoice.payment_failed,
//       transfer.created, transfer.reversed
//   • "Connected accounts"  → secret STRIPE_CONNECT_WEBHOOK_SECRET
//       account.updated, payout.paid, payout.failed
//
// Answers 200 when handled (or not ours), 400 on a bad signature, 500 to make Stripe retry.

import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import type Stripe from 'npm:stripe@23';

import { adminClient, json } from '../_shared/account.ts';
import { cryptoProvider, refundPayment, releasePayment, saveAccount, stripeClient, tellBoth, usd, type PaymentRow } from '../_shared/stripe.ts';

type Db = SupabaseClient;
const now = () => new Date().toISOString();
const idOf = (x: unknown) => (typeof x === 'string' ? x : x && typeof x === 'object' && 'id' in x ? String((x as { id: string }).id) : null);

/* ---------- project payments ---------- */

async function projectPaid(db: Db, stripe: Stripe, session: Stripe.Checkout.Session) {
  const paymentId = session.metadata?.payment_id ?? session.client_reference_id;
  if (!paymentId) return;
  const piId = idOf(session.payment_intent);
  let chargeId: string | null = null;
  if (piId) {
    const pi = await stripe.paymentIntents.retrieve(piId);
    chargeId = idOf(pi.latest_charge);
  }
  const { data: pay } = await db.from('payments').select('*').eq('id', paymentId).maybeSingle();
  if (!pay) return;
  const row = pay as PaymentRow;
  if (!['pending', 'failed'].includes(row.status)) return; // handled already

  // Newest version so far: the 7-day release clock starts there (023 trigger moves it later).
  let delivered: string | null = null;
  if (row.project_id) {
    const { data: v } = await db.from('versions').select('created_at').eq('project_id', row.project_id).order('created_at', { ascending: false }).limit(1);
    delivered = v?.[0]?.created_at ?? null;
  }
  const { data: updated } = await db
    .from('payments')
    .update({ status: 'paid', paid_at: now(), stripe_payment_intent: piId, stripe_charge_id: chargeId, stripe_checkout_id: session.id, delivered_at: delivered, updated_at: now() })
    .eq('id', row.id)
    .in('status', ['pending', 'failed'])
    .select('*');
  const paid = updated?.[0] as PaymentRow | undefined;
  if (!paid) return;

  // Paid twice for one project (two checkouts open at once): give the second one back.
  if (paid.project_id) {
    const { data: other } = await db.from('payments').select('id').eq('project_id', paid.project_id).neq('id', paid.id).in('status', ['paid', 'released', 'disputed']).limit(1);
    if (other?.length) {
      await refundPayment(db, stripe, paid, 'paid twice');
      return;
    }
  }

  await tellBoth(db, paid, {
    by: paid.user_id,
    title: `${usd(paid.amount_cents)} paid · held by Duoreels`,
    body: `${paid.project_name} · goes to the editor when the final is approved`,
    tag: 'PAID',
    tone: 'violet',
  });

  // Approved before the money arrived: send it on now.
  if (paid.project_id) {
    const { data: p } = await db.from('projects').select('status').eq('id', paid.project_id).maybeSingle();
    if (p?.status === 'done') await releasePayment(db, stripe, paid);
  }
}

async function projectFailed(db: Db, paymentId: string | null | undefined) {
  if (!paymentId) return;
  await db.from('payments').update({ status: 'failed', updated_at: now() }).eq('id', paymentId).eq('status', 'pending');
}

async function paymentByCharge(db: Db, chargeId: string | null, piId: string | null) {
  if (chargeId) {
    const { data } = await db.from('payments').select('*').eq('stripe_charge_id', chargeId).maybeSingle();
    if (data) return data as PaymentRow;
  }
  if (piId) {
    const { data } = await db.from('payments').select('*').eq('stripe_payment_intent', piId).maybeSingle();
    if (data) return data as PaymentRow;
  }
  return null;
}

async function chargeRefunded(db: Db, charge: Stripe.Charge) {
  const piId = idOf(charge.payment_intent);
  const pay = await paymentByCharge(db, charge.id, piId);
  if (pay && charge.refunded && pay.status !== 'refunded') {
    await db.from('payments').update({ status: 'refunded', refunded_at: now(), release_error: null, updated_at: now() }).eq('id', pay.id);
    if (pay.status === 'released') console.warn('[stripe-webhook] refunded after release; reverse the transfer in Stripe if needed', pay.id);
  }
  if (piId && charge.refunded) await db.from('purchases').update({ status: 'refunded' }).eq('stripe_payment_intent', piId);
}

async function disputeCreated(db: Db, dispute: Stripe.Dispute) {
  const pay = await paymentByCharge(db, idOf(dispute.charge), idOf(dispute.payment_intent));
  if (!pay || !['paid', 'released'].includes(pay.status)) return;
  await db.from('payments').update({ status: 'disputed', disputed_at: now(), updated_at: now() }).eq('id', pay.id);
  await tellBoth(db, pay, { by: pay.user_id, title: 'Payment disputed', body: `${pay.project_name} · the card's bank is checking it`, tag: 'DISPUTED', tone: 'yellow' });
}

async function disputeClosed(db: Db, dispute: Stripe.Dispute) {
  const pay = await paymentByCharge(db, idOf(dispute.charge), idOf(dispute.payment_intent));
  if (!pay || pay.status !== 'disputed') return;
  const back = dispute.status === 'won' ? (pay.stripe_transfer_id ? 'released' : 'paid') : 'refunded';
  await db.from('payments').update({ status: back, ...(back === 'refunded' ? { refunded_at: now() } : {}), updated_at: now() }).eq('id', pay.id);
}

/* ---------- plans and packs ---------- */

type Product = 'vip' | 'svip' | 'ed_vip' | 'ed_svip';
const LIVE = ['active', 'trialing', 'past_due'];

async function userForCustomer(db: Db, customer: string | null, fallback?: string | null) {
  if (fallback) return fallback;
  if (!customer) return null;
  const { data } = await db.from('stripe_customers').select('user_id').eq('stripe_customer_id', customer).maybeSingle();
  return (data?.user_id as string) ?? null;
}

/** Copy the subscription (fresh from Stripe) and set the plan it gives. */
async function syncSubscription(db: Db, stripe: Stripe, subId: string) {
  const sub = await stripe.subscriptions.retrieve(subId);
  const product = sub.metadata?.product as Product | undefined;
  if (!product || !['vip', 'svip', 'ed_vip', 'ed_svip'].includes(product)) return;
  const uid = await userForCustomer(db, idOf(sub.customer), sub.metadata?.user_id);
  if (!uid) return;
  const s = sub as unknown as { current_period_end?: number; items: { data: { current_period_end?: number }[] } };
  const end = s.items?.data?.[0]?.current_period_end ?? s.current_period_end ?? null;
  await db.from('subscriptions').upsert({
    id: sub.id,
    user_id: uid,
    product,
    status: sub.status,
    cancel_at_period_end: !!sub.cancel_at_period_end,
    current_period_end: end ? new Date(end * 1000).toISOString() : null,
    updated_at: now(),
  });
  await applyPlans(db, uid);
}

/** What the person's live subscriptions give them (Free when none). */
async function applyPlans(db: Db, uid: string) {
  const { data } = await db.from('subscriptions').select('product, status, current_period_end').eq('user_id', uid).in('status', LIVE).order('updated_at', { ascending: false });
  const live = (data ?? []) as { product: Product; current_period_end: string | null }[];

  const creator = live.find((x) => x.product === 'svip') ?? live.find((x) => x.product === 'vip');
  const { data: prof } = await db.from('profiles').select('plan').eq('id', uid).maybeSingle();
  const plan = creator?.product ?? 'free';
  await db.from('profiles').update({ plan, trial_ends_at: creator?.current_period_end ?? null }).eq('id', uid);
  if (plan === 'vip' && prof?.plan !== 'vip') await db.rpc('grant_ai_credits', { p_uid: uid, p_add: 0, p_at_least: 30 });

  const editor = live.find((x) => x.product === 'ed_svip') ?? live.find((x) => x.product === 'ed_vip');
  const edPlan = editor ? (editor.product === 'ed_svip' ? 'svip' : 'vip') : 'free';
  await db.from('editor_pages').upsert({ owner_id: uid, plan: edPlan, updated_at: now() });
}

async function packPaid(db: Db, session: Stripe.Checkout.Session) {
  const purchaseId = session.metadata?.purchase_id ?? session.client_reference_id;
  if (!purchaseId) return;
  const { data } = await db
    .from('purchases')
    .update({ status: 'paid', paid_at: now(), stripe_payment_intent: idOf(session.payment_intent) })
    .eq('id', purchaseId)
    .eq('status', 'pending')
    .select('user_id, product');
  const row = data?.[0] as { user_id: string | null; product: string } | undefined;
  if (!row?.user_id) return;
  if (row.product === 'credits_50') await db.rpc('grant_ai_credits', { p_uid: row.user_id, p_add: 50, p_at_least: null });
  if (row.product === 'ed_top') {
    const { data: page } = await db.from('editor_pages').select('top_until').eq('owner_id', row.user_id).maybeSingle();
    const from = Math.max(Date.now(), page?.top_until ? new Date(page.top_until).getTime() : 0);
    await db.from('editor_pages').upsert({ owner_id: row.user_id, top_until: new Date(from + 7 * 86400000).toISOString(), updated_at: now() });
  }
}

/** Each paid month: VIP's 30 credits come back (credits you bought on top are kept). */
async function invoicePaid(db: Db, stripe: Stripe, invoice: Stripe.Invoice) {
  const inv = invoice as unknown as { subscription?: unknown; parent?: { subscription_details?: { subscription?: unknown } } };
  const subId = idOf(inv.parent?.subscription_details?.subscription ?? inv.subscription);
  if (!subId) return;
  await syncSubscription(db, stripe, subId);
  const { data } = await db.from('subscriptions').select('user_id, product').eq('id', subId).maybeSingle();
  if (data?.user_id && data.product === 'vip' && (invoice.amount_paid ?? 0) > 0) {
    await db.rpc('grant_ai_credits', { p_uid: data.user_id, p_add: 0, p_at_least: 30 });
  }
}

/* ---------- Connect ---------- */

async function payoutNews(db: Db, account: string | undefined, payout: Stripe.Payout, ok: boolean) {
  if (!account) return;
  const { data } = await db.from('payout_accounts').select('user_id').eq('stripe_account_id', account).maybeSingle();
  if (!data?.user_id) return;
  await db.from('activity').insert({
    owner_id: data.user_id,
    project_id: null,
    by_key: data.user_id,
    title: ok ? `${usd(payout.amount)} sent to your bank` : 'A payout to your bank didn’t go through',
    body: ok ? 'Payout arrived' : 'Check your bank details in Get paid',
    tag: ok ? 'PAYOUT' : 'CHECK BANK',
    tag_tone: ok ? 'grey' : 'yellow',
    action: 'review',
    unread: true,
    audience: 'self',
  });
}

/* ---------- the endpoint ---------- */

async function verify(stripe: Stripe, body: string, sig: string) {
  const secrets = [Deno.env.get('STRIPE_WEBHOOK_SECRET'), Deno.env.get('STRIPE_CONNECT_WEBHOOK_SECRET')].filter(Boolean) as string[];
  for (const secret of secrets) {
    try {
      return await stripe.webhooks.constructEventAsync(body, sig, secret, undefined, cryptoProvider);
    } catch {
      // try the next secret
    }
  }
  return null;
}

async function handle(db: Db, stripe: Stripe, event: Stripe.Event) {
  const o = event.data.object as unknown;
  switch (event.type) {
    case 'checkout.session.completed':
    case 'checkout.session.async_payment_succeeded': {
      const s = o as Stripe.Checkout.Session;
      const kind = s.metadata?.kind;
      if (kind === 'plan' && s.subscription) await syncSubscription(db, stripe, idOf(s.subscription)!);
      else if (s.payment_status !== 'paid') return; // async payment: wait for async_payment_succeeded
      else if (kind === 'project') await projectPaid(db, stripe, s);
      else if (kind === 'pack') await packPaid(db, s);
      return;
    }
    case 'checkout.session.async_payment_failed':
    case 'checkout.session.expired': {
      const s = o as Stripe.Checkout.Session;
      if (s.metadata?.kind === 'project') await projectFailed(db, s.metadata.payment_id);
      if (s.metadata?.kind === 'pack' && s.metadata.purchase_id) await db.from('purchases').update({ status: 'failed' }).eq('id', s.metadata.purchase_id).eq('status', 'pending');
      return;
    }
    case 'payment_intent.payment_failed': {
      const pi = o as Stripe.PaymentIntent;
      // Card declined inside Checkout: the person can try again on the same page, so only log it.
      console.log('[stripe-webhook] payment failed', pi.metadata?.payment_id ?? pi.metadata?.purchase_id ?? '');
      return;
    }
    case 'charge.refunded':
      return chargeRefunded(db, o as Stripe.Charge);
    case 'charge.dispute.created':
      return disputeCreated(db, o as Stripe.Dispute);
    case 'charge.dispute.closed':
      return disputeClosed(db, o as Stripe.Dispute);
    case 'customer.subscription.created':
    case 'customer.subscription.updated':
    case 'customer.subscription.deleted':
      return syncSubscription(db, stripe, (o as Stripe.Subscription).id);
    case 'invoice.paid':
      return invoicePaid(db, stripe, o as Stripe.Invoice);
    case 'invoice.payment_failed':
      console.log('[stripe-webhook] invoice payment failed', (o as Stripe.Invoice).id);
      return;
    case 'transfer.created': {
      const t = o as Stripe.Transfer;
      if (t.metadata?.payment_id) await db.from('payments').update({ stripe_transfer_id: t.id, updated_at: now() }).eq('id', t.metadata.payment_id).is('stripe_transfer_id', null);
      return;
    }
    case 'transfer.reversed':
      console.warn('[stripe-webhook] transfer reversed', (o as Stripe.Transfer).id, (o as Stripe.Transfer).metadata?.payment_id ?? '');
      return;
    case 'account.updated':
      await saveAccount(db, o as Stripe.Account);
      return;
    case 'payout.paid':
      return payoutNews(db, event.account, o as Stripe.Payout, true);
    case 'payout.failed':
      return payoutNews(db, event.account, o as Stripe.Payout, false);
    default:
      return;
  }
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'Use POST' }, 405);
  const stripe = stripeClient();
  const db = adminClient();
  if (!stripe || !db) return json({ error: 'Not set up' }, 500);

  const sig = req.headers.get('Stripe-Signature');
  const body = await req.text();
  const event = sig ? await verify(stripe, body, sig) : null;
  if (!event) return json({ error: 'Bad signature' }, 400);

  const { data: seen } = await db.from('stripe_events').select('id').eq('id', event.id).maybeSingle();
  if (seen) return json({ ok: true, duplicate: true });

  try {
    await handle(db, stripe, event);
  } catch (e) {
    console.error('[stripe-webhook]', event.type, event.id, (e as Error).message);
    return json({ error: 'Try again' }, 500);
  }
  await db.from('stripe_events').insert({ id: event.id, type: event.type });
  return json({ ok: true });
});
