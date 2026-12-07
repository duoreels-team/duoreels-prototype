// Supabase Edge Function: send-push  (deploy with --no-verify-jwt: it checks every caller itself)
//
// Sends real push notifications through Expo's push service to the phones in public.push_tokens
// (025_push_notifications.sql), following each person's switches (profiles.notify_on, notify_*)
// and quiet hours (profiles.quiet_start / quiet_end in profiles.tz).
//
// Who may call:
//   • the database (025's triggers and jobs, through pg_net): x-cron-token header = 023's token
//     (private.app_secrets, checked with public.cron_token_ok);
//   • a server with the service role key in Authorization: Bearer …;
//   • a signed-in person, only for { test: true }: one test notification to their own phones.
//
//   POST { user_ids: uuid[] (or user_id), title, body, data: { url, as }, category }
//        → { sent, tokens, skipped }
//   POST { test: true }      → { sent, tokens }   (signed-in person, to themselves)
//   POST { receipts: true }  → { checked, removed }  (hourly job: reads Expo's receipts)
//
// category: versions · notes · more_time · messages · payments · invites · nudge · test
// Expo: up to 100 messages per send; receipts are read ~15 minutes later (on a later call or
// the hourly job) and tokens of uninstalled apps (DeviceNotRegistered) are deleted.
//
// Secrets: none needed. Optional: EXPO_ACCESS_TOKEN, only if "Enhanced push security" is on
// in expo.dev → your account → Settings → Access tokens.
// Deploy: app/deploy-functions.command

import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';

import { adminClient, caller, cors, json } from '../_shared/account.ts';

declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void } | undefined;

const SEND_URL = 'https://exp.host/--/api/v2/push/send';
const RECEIPTS_URL = 'https://exp.host/--/api/v2/push/getReceipts';
const RECEIPT_DELAY_MIN = 15;

type Category = 'versions' | 'notes' | 'more_time' | 'messages' | 'payments' | 'invites' | 'nudge' | 'test';
const PREF: Record<Exclude<Category, 'test'>, string> = {
  versions: 'notify_versions',
  notes: 'notify_replies',
  more_time: 'notify_more_time',
  messages: 'notify_messages',
  payments: 'notify_payments',
  invites: 'notify_invites',
  nudge: 'notify_versions',
};
const CATEGORIES = new Set<string>([...Object.keys(PREF), 'test']);
const SAFE_URL = /^[a-z-]+(\/[A-Za-z0-9-]+)*$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Profile = Record<string, unknown> & { id: string; notify_on?: boolean; quiet_start?: string | null; quiet_end?: string | null; tz?: string | null };
type Ticket = { status: 'ok' | 'error'; id?: string; message?: string; details?: { error?: string } };

function expoHeaders() {
  const h: Record<string, string> = { 'Content-Type': 'application/json', Accept: 'application/json', 'Accept-Encoding': 'gzip, deflate' };
  const t = Deno.env.get('EXPO_ACCESS_TOKEN');
  if (t) h.Authorization = `Bearer ${t}`;
  return h;
}

/** Inside this person's quiet hours, by their own clock (no time zone known: never quiet). */
function quietNow(p: Profile) {
  if (!p.tz || !p.quiet_start || !p.quiet_end) return false;
  try {
    const parts = new Intl.DateTimeFormat('en-GB', { timeZone: p.tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date());
    const h = Number(parts.find((x) => x.type === 'hour')?.value ?? 0);
    const m = Number(parts.find((x) => x.type === 'minute')?.value ?? 0);
    const now = h * 60 + m;
    const mins = (t: string) => {
      const [a, b] = t.split(':').map(Number);
      return a * 60 + (b || 0);
    };
    const s = mins(p.quiet_start);
    const e = mins(p.quiet_end);
    if (s === e) return false;
    return s < e ? now >= s && now < e : now >= s || now < e;
  } catch {
    return false;
  }
}

function wants(p: Profile, cat: Category) {
  if (cat === 'test') return true;
  if (p.notify_on === false) return false;
  if (p[PREF[cat]] === false) return false;
  return !quietNow(p);
}

/** Send to these tokens in chunks of 100; keep the tickets for receipts; drop dead tokens now. */
async function deliver(admin: SupabaseClient, tokens: string[], msg: { title: string; body: string; data: Record<string, unknown> }) {
  let sent = 0;
  const dead: string[] = [];
  const keep: { id: string; token: string }[] = [];
  for (let i = 0; i < tokens.length; i += 100) {
    const chunk = tokens.slice(i, i + 100);
    const messages = chunk.map((to) => ({ to, title: msg.title, body: msg.body, data: msg.data, sound: 'default', channelId: 'default', priority: 'high' }));
    try {
      const res = await fetch(SEND_URL, { method: 'POST', headers: expoHeaders(), body: JSON.stringify(messages) });
      const out = (await res.json().catch(() => null)) as { data?: Ticket[]; errors?: { code?: string; message?: string }[] } | null;
      if (!res.ok || !out?.data) {
        console.error('[send-push] expo said', res.status, JSON.stringify(out?.errors ?? null));
        continue;
      }
      out.data.forEach((t, k) => {
        if (t.status === 'ok' && t.id) {
          sent++;
          keep.push({ id: t.id, token: chunk[k] });
        } else if (t.details?.error === 'DeviceNotRegistered') dead.push(chunk[k]);
        else console.warn('[send-push] ticket error', t.details?.error ?? t.message);
      });
    } catch (e) {
      console.error('[send-push] send failed', String(e));
    }
  }
  if (keep.length) {
    const { error } = await admin.from('push_tickets').upsert(keep, { onConflict: 'id' });
    if (error) console.warn('[send-push] tickets', error.message);
  }
  if (dead.length) await admin.from('push_tokens').delete().in('token', dead);
  return sent;
}

/** Receipts for tickets older than 15 minutes: delete tokens of apps that are gone. */
async function checkReceipts(admin: SupabaseClient) {
  const before = new Date(Date.now() - RECEIPT_DELAY_MIN * 60_000).toISOString();
  const { data: rows } = await admin.from('push_tickets').select('id, token').lt('created_at', before).order('created_at').limit(1000);
  let removed = 0;
  if (rows?.length) {
    try {
      const res = await fetch(RECEIPTS_URL, { method: 'POST', headers: expoHeaders(), body: JSON.stringify({ ids: rows.map((r) => r.id) }) });
      const out = (await res.json().catch(() => null)) as { data?: Record<string, Ticket> } | null;
      if (res.ok && out?.data) {
        const dead: string[] = [];
        for (const r of rows) {
          const rc = out.data[r.id];
          if (rc?.status === 'error') {
            if (rc.details?.error === 'DeviceNotRegistered') dead.push(r.token);
            else console.warn('[send-push] receipt error', rc.details?.error ?? rc.message);
          }
        }
        if (dead.length) {
          await admin.from('push_tokens').delete().in('token', dead);
          removed = dead.length;
        }
        const done = rows.filter((r) => out.data![r.id]).map((r) => r.id);
        if (done.length) await admin.from('push_tickets').delete().in('id', done);
      }
    } catch (e) {
      console.error('[send-push] receipts failed', String(e));
    }
  }
  // Expo keeps receipts for 24 hours: anything older can go.
  await admin.from('push_tickets').delete().lt('created_at', new Date(Date.now() - 24 * 3600_000).toISOString());
  return { checked: rows?.length ?? 0, removed };
}

function later(p: Promise<unknown>) {
  if (typeof EdgeRuntime !== 'undefined' && EdgeRuntime?.waitUntil) EdgeRuntime.waitUntil(p);
  else p.catch(() => {});
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Use POST' }, 405);
  const admin = adminClient();
  if (!admin) return json({ error: 'Not set up' }, 500);

  const body = (await req.json().catch(() => ({}))) as {
    test?: boolean;
    receipts?: boolean;
    user_id?: string;
    user_ids?: string[];
    title?: string;
    body?: string;
    data?: { url?: string; as?: string | null };
    category?: string;
  };

  // Who is calling?
  let trusted = false;
  const cron = req.headers.get('x-cron-token');
  if (cron) {
    const { data: ok } = await admin.rpc('cron_token_ok', { p_token: cron });
    trusted = ok === true;
    if (!trusted) return json({ error: 'Not allowed' }, 401);
  } else {
    const bearer = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
    const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    trusted = !!bearer && !!service && bearer === service;
  }

  // A signed-in person: only their own test notification.
  if (!trusted) {
    const user = await caller(req);
    if (!user) return json({ error: 'Sign in first', code: 'signin' }, 401);
    if (body.test !== true) return json({ error: 'Not allowed' }, 403);
    const { data: rows } = await admin.from('push_tokens').select('token').eq('user_id', user.id);
    const tokens = (rows ?? []).map((r) => r.token as string);
    if (!tokens.length) return json({ sent: 0, tokens: 0 });
    const sent = await deliver(admin, tokens, {
      title: 'Duoreels',
      body: 'Test ping · this is how updates will look',
      data: { url: 'notifications', category: 'test' },
    });
    console.log('[send-push] test', JSON.stringify({ sent, tokens: tokens.length }));
    later(checkReceipts(admin));
    return json({ sent, tokens: tokens.length });
  }

  if (body.receipts === true) {
    const r = await checkReceipts(admin);
    console.log('[send-push] receipts', JSON.stringify(r));
    return json(r);
  }

  // Server send.
  const ids = [...new Set([...(body.user_ids ?? []), ...(body.user_id ? [body.user_id] : [])])].filter((x) => typeof x === 'string' && UUID.test(x)).slice(0, 500);
  const category = (CATEGORIES.has(body.category ?? '') ? body.category : 'versions') as Category;
  const title = String(body.title ?? '').trim().slice(0, 120);
  const text = String(body.body ?? '').trim().slice(0, 240);
  if (!ids.length || (!title && !text)) return json({ error: 'Nothing to send' }, 400);
  const url = typeof body.data?.url === 'string' && SAFE_URL.test(body.data.url) ? body.data.url : null;
  const as = body.data?.as === 'creator' || body.data?.as === 'editor' ? body.data.as : null;

  const { data: people, error: pe } = await admin.from('profiles').select('*').in('id', ids);
  if (pe) console.warn('[send-push] profiles', pe.message);
  const ok = new Set(((people ?? []) as Profile[]).filter((p) => wants(p, category)).map((p) => p.id));
  const { data: rows } = ok.size ? await admin.from('push_tokens').select('token').in('user_id', [...ok]) : { data: [] };
  const tokens = [...new Set((rows ?? []).map((r) => r.token as string))];
  const sent = tokens.length ? await deliver(admin, tokens, { title: title || 'Duoreels', body: text, data: { url, as, category } }) : 0;
  console.log('[send-push]', category, JSON.stringify({ people: ids.length, wanted: ok.size, tokens: tokens.length, sent }));
  later(checkReceipts(admin));
  return json({ sent, tokens: tokens.length, skipped: ids.length - ok.size });
});
