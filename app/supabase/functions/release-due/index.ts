// Supabase Edge Function: release-due  (deploy with --no-verify-jwt)
//
// Called every hour by pg_cron through pg_net (023_payments.sql, job "release-due-payments").
// Releases what is due:
//   • held payments whose newest version was delivered 7+ days ago, still waiting on the
//     creator (no notes sent since) and not disputed — public.payments_due_for_release();
//   • held payments on approved projects that waited for the editor to set up payouts.
//
// Auth: the x-cron-token header must match the token 023 made inside the database
// (private.app_secrets, checked with public.cron_token_ok). No JWT, so nobody else can run it.
//
//   POST {} → { released, waiting, failed }
// Secrets: STRIPE_SECRET_KEY. Deploy: app/deploy-functions.command

import { adminClient, json } from '../_shared/account.ts';
import { releasePayment, stripeClient, type PaymentRow } from '../_shared/stripe.ts';

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'Use POST' }, 405);
  const admin = adminClient();
  const stripe = stripeClient();
  if (!admin || !stripe) return json({ error: 'Not set up' }, 500);

  const token = req.headers.get('x-cron-token') ?? '';
  const { data: ok } = await admin.rpc('cron_token_ok', { p_token: token });
  if (ok !== true) return json({ error: 'Not allowed' }, 401);

  // 1. Seven days after delivery.
  const { data: due, error } = await admin.rpc('payments_due_for_release');
  if (error) console.error('payments_due_for_release', error.code, error.message);
  const ids = new Set<string>(((due ?? []) as (string | { payments_due_for_release: string })[]).map((x) => (typeof x === 'string' ? x : x.payments_due_for_release)));

  // 2. Approved projects whose editor wasn't ready for payouts yet.
  const { data: waiting } = await admin.from('payments').select('id, project_id').eq('status', 'paid').eq('release_error', 'editor_not_ready').limit(50);
  const projectIds = (waiting ?? []).map((w) => w.project_id).filter(Boolean);
  if (projectIds.length) {
    const { data: doneProjects } = await admin.from('projects').select('id').in('id', projectIds).eq('status', 'done');
    const done = new Set((doneProjects ?? []).map((p) => p.id));
    for (const w of waiting ?? []) if (w.project_id && done.has(w.project_id)) ids.add(w.id);
  }

  const counts = { released: 0, waiting: 0, failed: 0 };
  if (!ids.size) return json(counts);
  const { data: rows } = await admin.from('payments').select('*').in('id', [...ids]).eq('status', 'paid');
  for (const pay of (rows ?? []) as PaymentRow[]) {
    const r = await releasePayment(admin, stripe, pay);
    if (r === 'released') counts.released++;
    else if (r === 'waiting') counts.waiting++;
    else if (r === 'failed') counts.failed++;
  }
  console.log('[release-due]', JSON.stringify(counts));
  return json(counts);
});
