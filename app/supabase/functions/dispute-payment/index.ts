// Supabase Edge Function: dispute-payment
//
// The creator disputes a project before the payment is released: the held payment is marked
// 'disputed' (so it can never be released automatically) and refunded in full through Stripe
// (status 'refunded'). Both people get an activity row. If Stripe can't refund right now, the
// payment stays 'disputed' and held — never sent to the editor — until the team sorts it out.
//
//   POST { projectId, reason? }  → { result: "refunded" | "disputed" }
//   Errors: { error, code: "signin" | "setup" | "bad" | "none" }
//
// Secrets: STRIPE_SECRET_KEY. Deploy: app/deploy-functions.command

import { adminClient, caller, cors, json } from '../_shared/account.ts';
import { refundPayment, stripeClient, tellBoth, usd, type PaymentRow } from '../_shared/stripe.ts';

const uuid = (v: unknown) => (typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v) ? v : null);

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Use POST' }, 405);

  const user = await caller(req);
  if (!user) return json({ error: 'Not signed in', code: 'signin' }, 401);
  const admin = adminClient();
  const stripe = stripeClient();
  if (!admin || !stripe) return json({ error: 'Not set up', code: 'setup' }, 500);

  const body = await req.json().catch(() => ({}));
  const projectId = uuid(body.projectId);
  if (!projectId) return json({ error: 'Which project?', code: 'bad' }, 400);
  const reason = String(body.reason ?? '').slice(0, 300);

  const { data } = await admin.from('payments').select('*').eq('project_id', projectId).eq('user_id', user.id).eq('status', 'paid');
  const held = (data ?? []) as PaymentRow[];
  if (!held.length) return json({ error: 'Nothing held to dispute', code: 'none' }, 409);

  let result: 'refunded' | 'disputed' = 'refunded';
  for (const pay of held) {
    const now = new Date().toISOString();
    await admin.from('payments').update({ status: 'disputed', disputed_at: now, updated_at: now }).eq('id', pay.id).eq('status', 'paid');
    const ok = await refundPayment(admin, stripe, { ...pay, status: 'paid' }, reason || 'dispute');
    if (!ok) result = 'disputed';
    await tellBoth(admin, pay, {
      by: user.id,
      title: ok ? `${usd(pay.amount_cents + pay.fee_cents)} refunded` : 'Payment on hold',
      body: ok ? `${pay.project_name} · disputed, refunded to the creator` : `${pay.project_name} · disputed, held by Duoreels`,
      tag: 'DISPUTED',
      tone: 'yellow',
    });
  }
  console.log('[dispute-payment]', projectId, result, reason ? 'with reason' : '');
  return json({ result });
});
