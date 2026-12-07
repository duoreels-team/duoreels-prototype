// Supabase Edge Function: connect-return  (deploy with --no-verify-jwt)
//
// Stripe Checkout and Connect onboarding only send people back to https pages. This is that
// page: it forwards straight into the app with a 302 —
//   …/connect-return?result=paid&to=duoreels://pay-return  →  duoreels://pay-return?result=paid
// Only app links are allowed as `to` (duoreels://, Expo Go exp://, local web, APP_WEB_ORIGINS),
// so it can't be used to send people to other websites. Nothing secret passes through here.

import { safeAppUrl } from '../_shared/stripe.ts';

const RESULTS = new Set(['paid', 'cancel', 'done', 'refresh', 'plan', 'credits']);

Deno.serve((req) => {
  const u = new URL(req.url);
  const to = safeAppUrl(u.searchParams.get('to')) ?? 'duoreels://pay-return';
  const r = u.searchParams.get('result') ?? '';
  const result = RESULTS.has(r) ? r : 'done';
  const dest = `${to}${to.includes('?') ? '&' : '?'}result=${result}`;
  const page = `<!doctype html><meta name="viewport" content="width=device-width"><title>Duoreels</title>
<body style="background:#000;color:#fff;font-family:-apple-system,system-ui,sans-serif;text-align:center;padding:60px 20px">
<p>Back to Duoreels…</p><p><a style="color:#8E6CFF" href="${dest.replace(/"/g, '&quot;')}">Open the app</a></p></body>`;
  return new Response(page, { status: 302, headers: { Location: dest, 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
});
