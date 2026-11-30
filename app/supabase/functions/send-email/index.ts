// Supabase Edge Function: send-email
//
// Sends Duoreels product emails (templates come from emails/build.py → templates.ts).
//
//   POST { type: "invite" | "welcome-creator" | "welcome-editor" | "nudge-creator" | "nudge-editor",
//          to: "leo@parkcuts.com", data: { creator_name: "Maya", … }, key?: "nudge:version:<id>" }
//
// • Called by the database (013_emails.sql) when an invite is made, someone signs up,
//   a new version is uploaded or a round of notes is sent, and once a day by the nudge sweep.
// • "key" makes it send once: the same key is never sent twice (email_log).
// • The sign-in code is sent by Supabase Auth itself (app/supabase/templates/sign-in-code.html).
//
// Secrets (Supabase → Edge Functions → Secrets):
//   RESEND_API_KEY   from resend.com (free: 3,000 emails a month)
//   EMAIL_FROM       e.g.  Duoreels <hello@updates.duoreels.com>   (a domain verified in Resend)
//   EMAIL_HOOK_SECRET  any long random string; the database sends it so nobody else can call this
// Deploy: npx supabase functions deploy send-email --project-ref tmdnakzbkwitdvxfjxpy --no-verify-jwt --use-api

import { createClient } from 'npm:@supabase/supabase-js@2';
import { TEMPLATES } from './templates.ts';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-hook-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const MONO = 'ui-monospace,SFMono-Regular,Menlo,Consolas,monospace';
const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

/** "0:05|Hold the hook…\n0:12|…"  → table rows (HTML) or lines (text). */
function notesHtml(raw: string, accent: string) {
  const rows = raw.split('\n').filter(Boolean).map((l) => {
    const [t, x] = l.split('|');
    return `<tr><td style="width:56px;padding:10px 0;border-top:1px solid #E6E6EA;font:600 13px/1.4 ${MONO};color:${accent};vertical-align:top">${esc(t)}</td>` +
      `<td style="padding:10px 0;border-top:1px solid #E6E6EA;font:15px/1.45 ${FONT};color:#111114">${esc(x ?? '')}</td></tr>`;
  }).join('');
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 20px">${rows}</table>`;
}
const notesText = (raw: string) => raw.split('\n').filter(Boolean).map((l) => l.replace('|', '  ')).join('\n');

function render(type: string, data: Record<string, string>) {
  const t = TEMPLATES[type];
  if (!t) throw new Error(`Unknown email type: ${type}`);
  const d = { settings_url: 'https://duoreels.com/me/notifications', ...data };
  const fill = (s: string, html: boolean) =>
    s.replace(/\{\{(\w+)\}\}/g, (m, k) => (k in d ? (html ? esc(String(d[k])) : String(d[k])) : m));
  let html = t.html.replace('{{NOTES_TABLE}}', notesHtml(d.notes ?? '', t.accent));
  let text = t.text.replace('{{NOTES_TEXT}}', notesText(d.notes ?? ''));
  html = fill(html, true);
  text = fill(text, false);
  return { subject: fill(t.subject, false), html, text };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Use POST' }, 405);

  const hook = Deno.env.get('EMAIL_HOOK_SECRET');
  if (!hook || req.headers.get('x-hook-secret') !== hook) return json({ error: 'Not allowed' }, 401);
  const key = Deno.env.get('RESEND_API_KEY');
  const from = Deno.env.get('EMAIL_FROM') ?? 'Duoreels <onboarding@resend.dev>';
  if (!key) return json({ error: 'Email is not set up yet (RESEND_API_KEY)' }, 500);

  let body: { type?: string; to?: string; data?: Record<string, string>; key?: string };
  try {
    body = await req.json();
  } catch {
    return json({ error: 'Send JSON' }, 400);
  }
  const { type, to, data = {}, key: onceKey } = body;
  if (!type || !to) return json({ error: 'type and to are required' }, 400);

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

  // Send once per key (e.g. one reminder per version, then quiet).
  if (onceKey) {
    const { error } = await admin.from('email_log').insert({ key: onceKey, type, to_email: to });
    if (error) return json({ skipped: 'already sent', key: onceKey });
  }

  let mail;
  try {
    mail = render(type, data);
  } catch (e) {
    return json({ error: String(e) }, 400);
  }

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from, to: [to], subject: mail.subject, html: mail.html, text: mail.text }),
  });
  if (!res.ok) {
    const detail = await res.text();
    console.error('resend', res.status, detail);
    if (onceKey) await admin.from('email_log').delete().eq('key', onceKey); // let it retry
    return json({ error: 'Could not send', status: res.status }, 502);
  }
  const out = await res.json();
  if (onceKey) await admin.from('email_log').update({ provider_id: out.id }).eq('key', onceKey);
  return json({ sent: true, id: out.id, subject: mail.subject });
});
