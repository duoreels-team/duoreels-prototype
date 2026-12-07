// Supabase Edge Function: pay-project
//
// The creator pays for a project. Makes a Stripe Checkout Session (card, Apple Pay, Google Pay —
// whatever is switched on in Stripe → Settings → Payment methods) for the project price plus the
// Duoreels service fee. The money is charged on the Duoreels platform account with
// transfer_group = project id and HELD: nothing goes to the editor until the creator approves
// the final (release-payment) or 7 days pass after the newest version (release-due).
//
//   POST { projectId, returnUrl }  → { url, paymentId }      open url in the browser
//   Errors: { error, code: "signin" | "off" | "setup" | "bad" | "free" | "noeditor" | "paid" | "failed" }
//
// The payment row starts 'pending'; only stripe-webhook marks it 'paid'.
// Secrets: STRIPE_SECRET_KEY. Deploy: app/deploy-functions.command

import { adminClient, caller, cors, json } from '../_shared/account.ts';
import { customerFor, feeCents, paymentsOn, returnVia, safeAppUrl, stripeClient, DUOREELS_FEE_PCT } from '../_shared/stripe.ts';

const uuid = (v: unknown) => (typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v) ? v : null);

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
  const projectId = uuid(body.projectId);
  if (!projectId) return json({ error: 'Which project?', code: 'bad' }, 400);
  const appUrl = safeAppUrl(body.returnUrl);

  const { data: p } = await admin.from('projects').select('id, owner_id, name, price, editor_keys, is_sample').eq('id', projectId).maybeSingle();
  if (!p || p.owner_id !== user.id || p.is_sample) return json({ error: 'Not your project', code: 'bad' }, 403);

  const amount = Math.round(Number(p.price ?? 0) * 100);
  if (!(amount > 0)) return json({ error: 'Nothing to pay', code: 'free' }, 400);

  // The editor: a real person who joined the project (020).
  const editorId = uuid((p.editor_keys ?? [])[0]);
  if (!editorId || editorId === user.id) return json({ error: 'No editor yet', code: 'noeditor' }, 400);
  const { data: member } = await admin.from('project_members').select('user_id').eq('project_id', projectId).eq('user_id', editorId).maybeSingle();
  if (!member) return json({ error: 'No editor yet', code: 'noeditor' }, 400);

  // Paid already (held or sent)? Then nothing to do.
  const { data: done } = await admin.from('payments').select('id').eq('project_id', projectId).in('status', ['paid', 'released', 'disputed']).limit(1);
  if (done?.length) return json({ error: 'Paid already', code: 'paid' }, 409);

  // An earlier checkout that was never finished: close it, so only one can be paid.
  const { data: open } = await admin.from('payments').select('id, stripe_checkout_id').eq('project_id', projectId).eq('status', 'pending');
  for (const o of open ?? []) {
    if (o.stripe_checkout_id) {
      try {
        await stripe.checkout.sessions.expire(o.stripe_checkout_id);
      } catch {
        // Already expired or completed: the webhook settles it (a second payment is refunded).
      }
    }
    await admin.from('payments').update({ status: 'failed', updated_at: new Date().toISOString() }).eq('id', o.id).eq('status', 'pending');
  }

  const fee = feeCents(amount);
  const { data: pay, error } = await admin
    .from('payments')
    .insert({ project_id: projectId, project_name: p.name ?? '', user_id: user.id, editor_id: editorId, amount_cents: amount, fee_cents: fee, currency: 'usd', status: 'pending' })
    .select('id')
    .single();
  if (error || !pay) {
    console.error('payments insert', error?.code, error?.message);
    return json({ error: 'Not set up', code: 'setup' }, 500);
  }

  try {
    const customer = await customerFor(admin, stripe, user);
    const session = await stripe.checkout.sessions.create(
      {
        mode: 'payment',
        customer,
        client_reference_id: pay.id,
        line_items: [
          { quantity: 1, price_data: { currency: 'usd', unit_amount: amount, product_data: { name: `${p.name || 'Project'} · editing` } } },
          { quantity: 1, price_data: { currency: 'usd', unit_amount: fee, product_data: { name: `Duoreels service fee ${DUOREELS_FEE_PCT}%` } } },
        ],
        payment_intent_data: {
          transfer_group: projectId,
          description: `Duoreels · ${p.name ?? ''}`.slice(0, 200),
          metadata: { kind: 'project', payment_id: pay.id, project_id: projectId },
        },
        metadata: { kind: 'project', payment_id: pay.id, project_id: projectId },
        success_url: returnVia(appUrl, 'paid'),
        cancel_url: returnVia(appUrl, 'cancel'),
      },
      { idempotencyKey: `checkout-${pay.id}` },
    );
    await admin.from('payments').update({ stripe_checkout_id: session.id, updated_at: new Date().toISOString() }).eq('id', pay.id);
    return json({ url: session.url, paymentId: pay.id });
  } catch (e) {
    console.error('checkout.sessions.create', (e as Error).message);
    await admin.from('payments').update({ status: 'failed', updated_at: new Date().toISOString() }).eq('id', pay.id);
    return json({ error: 'Could not start the payment', code: 'failed' }, 502);
  }
});
