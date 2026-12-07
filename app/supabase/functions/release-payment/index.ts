// Supabase Edge Function: release-payment
//
// The creator approved the final: send the held payment to the editor (Stripe transfer to their
// Connect account, source_transaction = the charge, amount = the charge minus the Duoreels fee).
// If the editor hasn't finished setting up payouts, the payment stays held and release-due
// tries again every hour.
//
//   POST { projectId }  → { result: "released" | "waiting" | "none" }
//   Errors: { error, code: "signin" | "setup" | "bad" | "notdone" | "failed" }
//
// Works even when payments_enabled is off, so money already taken always reaches the editor.
// Secrets: STRIPE_SECRET_KEY. Deploy: app/deploy-functions.command

import { adminClient, caller, cors, json } from '../_shared/account.ts';
import { releasePayment, stripeClient, type PaymentRow } from '../_shared/stripe.ts';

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

  const { data: p } = await admin.from('projects').select('id, owner_id, status').eq('id', projectId).maybeSingle();
  if (!p || p.owner_id !== user.id) return json({ error: 'Not your project', code: 'bad' }, 403);
  if (p.status !== 'done') return json({ error: 'Approve the final first', code: 'notdone' }, 409);

  const { data } = await admin.from('payments').select('*').eq('project_id', projectId).eq('user_id', user.id).eq('status', 'paid');
  const held = (data ?? []) as PaymentRow[];
  if (!held.length) return json({ result: 'none' });

  let result: 'released' | 'waiting' = 'released';
  for (const pay of held) {
    const r = await releasePayment(admin, stripe, pay);
    if (r === 'failed') return json({ error: 'Could not send it yet', code: 'failed' }, 502);
    if (r === 'waiting') result = 'waiting';
  }
  return json({ result });
});
