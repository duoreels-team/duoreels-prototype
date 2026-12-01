// Supabase Edge Function: send-email
//
// Sends the Duoreels product emails (Figma "Step 1 · Product emails") through Resend.
// The database calls it when something happens (014_emails.sql); the app calls it only
// for the hidden "Send test nudge now" row in Me › Notifications.
//
//   From the database (header x-hook-secret, checked against private.email_config):
//     { event: 'welcome',      user_id }                 → Welcome · creator / Welcome · editor
//     { event: 'invite',       invite_id }               → Invite (to editor)
//     { event: 'joined',       invite_id }               → Welcome · editor (an invite was accepted)
//     { event: 'member',       project_id, user_id }     → Welcome · editor (a real editor joined)
//     { event: 'notes-sent',   project_id }              → Nudge · editor (one per round)
//     { event: 'nudge',        version_id }              → Nudge · creator (24 h, no notes, once per version)
//     { event: 'test-email',   name|'all', to }          → product emails with sample data (a preview, from SQL)
//     { event: 'test-sign-in', to }                      → the sign-in code email with sample code 482913 (a preview, from SQL)
//   From the app (signed-in user's token):
//     { event: 'test-nudge' }                            → Nudge · creator right now, to yourself
//
// • Every email is logged in public.email_log; the same key is never sent twice.
// • Reminders respect Me › Notifications (master switch + kind) and the project's bell.
// • Demo editors (Leo, Sara…) aren't real: their emails go to the signed-in creator, with
//   "[Demo · to Leo]" in front of the subject.
// • If Resend refuses a recipient (onboarding@resend.dev only delivers to your own Resend
//   address), the reply and the log say so clearly. Nothing crashes.
//
// Secret (Supabase → Edge Functions → Secrets): RESEND_API_KEY. Nothing else.
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase on the server.
// Deploy with "Verify JWT" OFF (the function checks the hook secret / the user itself).

import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';

import { ASSET_BASE, DEMO_PEOPLE, EMAIL_FROM, TIME_ZONE, webOpen } from '../_shared/emails/config.ts';
import { HEADLINE_WORD, MORE_TR, NOTE_TR, NOTES_WRAP, SAMPLES, SIGNIN_SAMPLE, TEMPLATES } from '../_shared/emails/templates.ts';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-hook-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

type Row = Record<string, any>;
type Result = { sent: true; id: string; to: string; subject: string } | { sent: false; status: string; message: string };
type Data = Record<string, string>;

// ── small helpers ────────────────────────────────────────────────────
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const first = (name?: string | null, fallback = 'there') => (name ?? '').trim().split(/\s+/)[0] || fallback;
const demo = (key?: string | null) => (key ? DEMO_PEOPLE[key] : undefined);

/** "12.4" from a date column ('2026-12-04') or a timestamp. */
function md(value?: string | Date | null) {
  if (!value) return '';
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return `${Number(value.slice(5, 7))}.${Number(value.slice(8, 10))}`;
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: TIME_ZONE, month: 'numeric', day: 'numeric' }).formatToParts(new Date(value));
  return `${parts.find((p) => p.type === 'month')!.value}.${parts.find((p) => p.type === 'day')!.value}`;
}
const dayKey = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE }).format(d); // 2026-12-04
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86_400_000);
function when(ts: string) {
  const day = dayKey(new Date(ts));
  if (day === dayKey(new Date())) return 'today';
  if (day === dayKey(addDays(new Date(), -1))) return 'yesterday';
  return `on ${md(ts)}`;
}
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

function render(name: string, data: Data, notes?: { rows: [string, string][]; more: string }) {
  const t = TEMPLATES[name];
  const fill = (s: string, html: boolean) =>
    s
      .replace(/<!--if:(\w+)-->([\s\S]*?)<!--endif:\1-->/g, (_, k, inner) => (data[k] ? inner : ''))
      .replace(/\{\{(\w+)\}\}/g, (m, k) => (k in data ? (html ? esc(data[k]) : data[k]) : m));
  let html = t.html;
  let text = t.text;
  if (notes) {
    const rows = notes.rows.map(([tm, x]) => NOTE_TR.replace('{{accent}}', t.accent).replace('{{t}}', esc(tm)).replace('{{x}}', esc(x))).join('') + (notes.more ? MORE_TR.replace('{{more}}', esc(notes.more)) : '');
    html = html.replace('{{NOTES_TABLE}}', NOTES_WRAP.replace('{{rows}}', rows));
    text = text.replace('{{NOTES_TEXT}}', notes.rows.map(([tm, x]) => `${tm}  ${x}`).join('\n') + (notes.more ? `\n${notes.more}` : ''));
  }
  // The headline: one protected box per word, so Gmail's dark mode can't misalign a 2-line box.
  const words = (h: string) =>
    h.replace(/<!--hw-->([\s\S]*?)<!--\/hw-->/g, (_, inner: string) => inner.split(/\s+/).filter(Boolean).map((w) => HEADLINE_WORD.replace('{w}', w)).join(' '));
  return { subject: fill(t.subject, false), html: words(fill(html, true)), text: fill(text, false) };
}

// ── the sender ───────────────────────────────────────────────────────
type Mail = {
  key: string; // never the same key twice
  kind: 'invite' | 'welcome-creator' | 'welcome-editor' | 'nudge-creator' | 'nudge-editor' | 'test-sign-in';
  template: string;
  toUser: string | null; // whose inbox (and whose switches)
  toEmail: string | null;
  projectId?: string | null;
  demoFor?: string; // "Leo" → "[Demo · to Leo] …"
  data: Data;
  notes?: { rows: [string, string][]; more: string };
  check?: 'versions' | 'replies'; // Me › Notifications switch that turns this off
  projectBell?: boolean; // the project's own notifications switch
  raw?: { subject: string; html: string; text: string }; // already-built email (test-sign-in)
};

async function send(db: SupabaseClient, m: Mail): Promise<Result> {
  if (!m.toEmail) return { sent: false, status: 'skipped', message: 'No email address for this person.' };
  const data: Data = { settings_url: webOpen('notifications'), email: m.toEmail, ...m.data };
  const mail = m.raw ?? render(m.template, data, m.notes);
  if (m.demoFor) mail.subject = `[Demo · to ${m.demoFor}] ${mail.subject}`;
  const log = { key: m.key, user_id: m.toUser, kind: m.kind, project_id: m.projectId ?? null, to_email: m.toEmail, subject: mail.subject };

  // Me › Notifications: if they turned this kind off, don't send it.
  if (m.check && m.toUser) {
    const { data: p } = await db.from('profiles').select('notify_on, notify_versions, notify_replies').eq('id', m.toUser).maybeSingle();
    const on = p?.notify_on !== false && (m.check === 'versions' ? p?.notify_versions : p?.notify_replies) !== false;
    const off = !on ? 'Turned off in Me › Notifications.' : m.projectBell === false ? 'Notifications are off for this project.' : '';
    if (off) {
      await db.from('email_log').upsert({ ...log, status: 'skipped', detail: off }, { onConflict: 'key', ignoreDuplicates: true });
      console.log('[email] skipped', m.kind, off);
      return { sent: false, status: 'skipped', message: off };
    }
  }

  // Send once per key. A failed try (network) may go again; anything else is done.
  const ins = await db.from('email_log').insert({ ...log, status: 'sending' });
  if (ins.error) {
    const { data: old } = await db.from('email_log').select('status').eq('key', m.key).maybeSingle();
    if (old?.status !== 'failed') return { sent: false, status: 'already', message: `Already ${old?.status ?? 'sent'} (${m.key}).` };
    await db.from('email_log').update({ ...log, status: 'sending', detail: null }).eq('key', m.key);
  }

  const key = Deno.env.get('RESEND_API_KEY');
  if (!key) {
    await db.from('email_log').update({ status: 'failed', detail: 'RESEND_API_KEY is not set in Supabase secrets.' }).eq('key', m.key);
    return { sent: false, status: 'failed', message: 'Email is not set up yet: add the RESEND_API_KEY secret in Supabase.' };
  }
  let res: Response;
  try {
    res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: EMAIL_FROM, to: [m.toEmail], subject: mail.subject, html: mail.html, text: mail.text }),
    });
  } catch (e) {
    await db.from('email_log').update({ status: 'failed', detail: `Network: ${e}` }).eq('key', m.key);
    return { sent: false, status: 'failed', message: 'Could not reach Resend. Try again.' };
  }
  const out = await res.json().catch(() => ({}));
  if (!res.ok) {
    // 403 = Resend won't deliver to this address (onboarding@resend.dev → only your own Resend email),
    // 429 = daily limit (100 a day on the free plan), 422 = bad address.
    const why = String(out?.message ?? out?.error ?? res.statusText);
    const status = res.status === 403 || res.status === 422 ? 'refused' : res.status === 429 ? 'limited' : 'failed';
    const message =
      status === 'refused'
        ? `Resend refused ${m.toEmail}: ${why} (With onboarding@resend.dev, Resend only delivers to the email you signed up to Resend with.)`
        : status === 'limited'
          ? `Resend says too many emails (free plan: 100 a day). ${why}`
          : `Resend error ${res.status}: ${why}`;
    console.warn('[email]', m.kind, message);
    await db.from('email_log').update({ status, detail: message }).eq('key', m.key);
    return { sent: false, status, message };
  }
  await db.from('email_log').update({ status: 'sent', resend_id: out.id, detail: null }).eq('key', m.key);
  console.log('[email] sent', m.kind, out.id);
  return { sent: true, id: out.id, to: m.toEmail, subject: mail.subject };
}

// ── lookups ──────────────────────────────────────────────────────────
async function emailOf(db: SupabaseClient, uid?: string | null) {
  if (!uid) return null;
  const { data } = await db.auth.admin.getUserById(uid);
  return data?.user?.email ?? null;
}
async function profileOf(db: SupabaseClient, uid?: string | null): Promise<Row | null> {
  if (!uid) return null;
  return (await db.from('profiles').select('id, name, role').eq('id', uid).maybeSingle()).data;
}
async function projectOf(db: SupabaseClient, id?: string | null): Promise<Row | null> {
  if (!id) return null;
  return (await db.from('projects').select('*').eq('id', id).maybeSingle()).data;
}
/** A picture for the email: sample photos from GitHub Pages, uploads as a 7-day link. */
async function pictureUrl(db: SupabaseClient, path?: string | null) {
  if (!path) return '';
  if (path.startsWith('sample:')) return `${ASSET_BASE}/img/${path.slice(7)}.jpg`;
  if (path.startsWith('sample-video:')) return '';
  if (/^https:\/\//.test(path)) return path;
  const { data } = await db.storage.from('project-files').createSignedUrl(path, 7 * 86_400);
  return data?.signedUrl ?? '';
}
async function footageLine(db: SupabaseClient, projectId: string) {
  const { data } = await db.from('footage').select('size_bytes').eq('project_id', projectId).eq('kind', 'clip');
  const n = data?.length ?? 0;
  if (!n) return 'On its way';
  const bytes = data!.reduce((s, r) => s + (Number(r.size_bytes) || 0), 0);
  const size = bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : bytes > 0 ? `${Math.max(1, Math.round(bytes / 1e6))} MB` : '';
  return `${n} ${n === 1 ? 'clip' : 'clips'}${size ? ` · ${size}` : ''}`;
}

// ── the six emails ───────────────────────────────────────────────────
async function welcome(db: SupabaseClient, userId: string) {
  const p = await profileOf(db, userId);
  if (!p) return { sent: false, status: 'skipped', message: 'No profile.' } as Result;
  const editor = p.role === 'editor';
  return send(db, {
    key: `welcome:${userId}`,
    kind: editor ? 'welcome-editor' : 'welcome-creator',
    template: editor ? 'welcome-editor-new' : 'welcome-creator',
    toUser: userId,
    toEmail: await emailOf(db, userId),
    data: { first_name: first(p.name), project_url: editor ? webOpen('ed-all') : webOpen('new-project') },
  });
}

async function invite(db: SupabaseClient, inviteId: string): Promise<Result> {
  const inv = (await db.from('invites').select('*').eq('id', inviteId).maybeSingle()).data;
  const p = await projectOf(db, inv?.project_id);
  if (!inv || !p) return { sent: false, status: 'skipped', message: 'Invite not found.' };
  if (p.is_draft) return { sent: false, status: 'skipped', message: 'Project is still a draft; sent when it’s created.' };
  const creatorId = inv.invited_by ?? p.owner_id;
  const creator = await profileOf(db, creatorId);
  const d = demo(inv.editor_key);
  const up = Number(p.upfront_percent ?? 50);
  return send(db, {
    key: `invite:${inv.id}`,
    kind: 'invite',
    template: 'invite',
    toUser: inv.email ? null : creatorId,
    toEmail: inv.email ?? (await emailOf(db, creatorId)),
    projectId: p.id,
    demoFor: inv.email ? undefined : d?.name,
    data: {
      creator_name: first(creator?.name, 'Your creator'),
      creator_full: creator?.name?.trim() || 'A creator',
      editor_first: d?.name ?? 'there',
      project_name: p.name,
      brief: p.brief?.trim() || 'It’s on the project.',
      price: p.price != null ? `$${p.price}` : 'Set in the app',
      rounds: String(p.rounds ?? 3),
      due: md(p.first_cut_at ?? p.due_date) || 'soon',
      pay_split: `${up}% to start · ${100 - up}% on approval`,
      project_url: webOpen(`join/${inv.id}`),
    },
  });
}

async function joined(db: SupabaseClient, projectId: string, editor: { userId?: string; key?: string | null }, logKey: string): Promise<Result> {
  const p = await projectOf(db, projectId);
  if (!p) return { sent: false, status: 'skipped', message: 'Project not found.' };
  const owner = await profileOf(db, p.owner_id);
  const real = editor.userId ? await profileOf(db, editor.userId) : null;
  const d = demo(editor.key);
  const to = real ? editor.userId! : p.owner_id;
  return send(db, {
    key: logKey,
    kind: 'welcome-editor',
    template: 'welcome-editor',
    toUser: to,
    toEmail: await emailOf(db, to),
    projectId: p.id,
    demoFor: real ? undefined : d?.name ?? 'your editor',
    data: {
      first_name: real ? first(real.name) : d?.name ?? 'there',
      creator_name: first(owner?.name, 'Your creator'),
      creator_full: owner?.name?.trim() || 'Your creator',
      project_name: p.name,
      due: md(p.first_cut_at ?? p.due_date) || 'soon',
      footage: await footageLine(db, p.id),
      project_url: webOpen(`project/${p.id}`),
    },
  });
}

async function notesSent(db: SupabaseClient, projectId: string): Promise<Result[]> {
  const p = await projectOf(db, projectId);
  if (!p || !p.current_version) return [];
  const v = (await db.from('versions').select('id, number').eq('project_id', p.id).eq('number', p.current_version).maybeSingle()).data;
  if (!v) return [];
  const { data: notes } = await db
    .from('notes')
    .select('time_seconds, body, kind, done')
    .eq('version_id', v.id)
    .eq('status', 'sent')
    .eq('by_key', 'M')
    .order('time_seconds');
  const n = notes?.length ?? 0;
  if (!n) return [];
  const owner = await profileOf(db, p.owner_id);
  const label: Record<string, string> = { voice: 'Voice note', draw: 'Drawing', image: 'Picture', pin: 'Pin', range: 'Range note' };
  const rows = notes!.slice(0, 3).map((x) => [clock(Number(x.time_seconds)), (x.body?.trim() || label[x.kind] || 'Note').slice(0, 140)] as [string, string]);
  const fixed = notes!.filter((x) => x.done).length;
  const data: Data = {
    creator_name: first(owner?.name, 'Your creator'),
    project_name: p.name,
    note_count: `${n} ${n === 1 ? 'note' : 'notes'}`,
    note_tag: `${n} new ${n === 1 ? 'note' : 'notes'}`,
    version: String(v.number),
    next_version: String(v.number + 1),
    due: md(p.due_date) || 'soon',
    fixed_part: fixed ? ` · ${fixed} already fixed` : '',
    project_url: webOpen(`project/${p.id}`),
  };
  const more = n > 3 ? `and ${n - 3} more` : '';

  // Real editors in the project get it themselves; a demo editor's copy goes to the creator.
  const { data: members } = await db.from('project_members').select('user_id').eq('project_id', p.id).neq('user_id', p.owner_id);
  const to = (members ?? []).map((m) => ({ user: m.user_id as string, demoFor: undefined as string | undefined }));
  if (!to.length) to.push({ user: p.owner_id, demoFor: demo(p.editor_keys?.[0])?.name ?? 'your editor' });
  const out: Result[] = [];
  for (const r of to) {
    out.push(
      await send(db, {
        key: `notes:${v.id}:${r.user}`,
        kind: 'nudge-editor',
        template: 'nudge-editor',
        toUser: r.user,
        toEmail: await emailOf(db, r.user),
        projectId: p.id,
        demoFor: r.demoFor,
        data,
        notes: { rows, more },
        check: 'replies',
        projectBell: p.notifications,
      }),
    );
  }
  return out;
}

async function nudgeCreator(db: SupabaseClient, versionId: string, test = false): Promise<Result> {
  const v = (await db.from('versions').select('*').eq('id', versionId).maybeSingle()).data;
  const p = await projectOf(db, v?.project_id);
  if (!v || !p) return { sent: false, status: 'skipped', message: 'Version not found.' };
  if (!test) {
    if (p.status !== 'in_progress' || p.current_version !== v.number) return { sent: false, status: 'skipped', message: 'Not the version to review anymore.' };
    const { count } = await db.from('notes').select('id', { count: 'exact', head: true }).eq('version_id', v.id).eq('by_key', 'M');
    if (count) return { sent: false, status: 'skipped', message: 'Notes already started.' };
  }
  const uploader = v.uploaded_by && v.uploaded_by !== p.owner_id ? await profileOf(db, v.uploaded_by) : null;
  const editorName = uploader ? first(uploader.name) : demo(v.by_key ?? p.editor_keys?.[0])?.name ?? 'Your editor';
  const due = p.due_date ? new Date(`${p.due_date}T12:00:00Z`) : addDays(new Date(), 3);
  const tomorrow = addDays(new Date(), 1);
  const notesBy = addDays(due, -2) > tomorrow ? addDays(due, -2) : tomorrow;
  return send(db, {
    key: test ? `test-nudge:${crypto.randomUUID()}` : `nudge:${v.id}`,
    kind: 'nudge-creator',
    template: 'nudge-creator',
    toUser: p.owner_id,
    toEmail: await emailOf(db, p.owner_id),
    projectId: p.id,
    data: {
      editor_name: editorName,
      project_name: p.name,
      version: String(v.number),
      next_version: String(v.number + 1),
      sent: when(v.created_at),
      notes_by: md(notesBy),
      due: md(due),
      thumb_url: (await pictureUrl(db, v.thumb_path)) || (await pictureUrl(db, p.cover_image)),
      project_url: webOpen(`project/${p.id}`),
    },
    check: 'versions',
    projectBell: p.notifications,
  });
}

// ── entry ────────────────────────────────────────────────────────────
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Use POST' }, 405);
  let body: Row;
  try {
    body = await req.json();
  } catch {
    return json({ error: 'Send JSON' }, 400);
  }
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

  try {
    // The app: "Send test nudge now" (Me › Notifications), only for your own projects.
    if (body.event === 'test-nudge') {
      const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
      const { data: u } = await db.auth.getUser(token);
      if (!u?.user) return json({ error: 'Sign in first' }, 401);
      const since = new Date(Date.now() - 3_600_000).toISOString();
      const { count } = await db.from('email_log').select('key', { count: 'exact', head: true }).eq('user_id', u.user.id).like('key', 'test-nudge:%').gte('created_at', since);
      if ((count ?? 0) >= 10) return json({ sent: false, status: 'limited', message: '10 test emails an hour. Try again later.' });
      const { data: p } = await db
        .from('projects')
        .select('id, current_version')
        .eq('owner_id', u.user.id)
        .eq('status', 'in_progress')
        .gt('current_version', 0)
        .order('updated_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (!p) return json({ sent: false, status: 'skipped', message: 'No project with a version to review yet.' });
      const v = (await db.from('versions').select('id').eq('project_id', p.id).eq('number', p.current_version).maybeSingle()).data;
      if (!v) return json({ sent: false, status: 'skipped', message: 'No version to review yet.' });
      return json(await nudgeCreator(db, v.id, true));
    }

    // Everything else comes from the database, with the secret it keeps in private.email_config.
    const secret = req.headers.get('x-hook-secret') ?? '';
    const { data: ok } = await db.rpc('email_hook_ok', { secret });
    if (ok !== true) return json({ error: 'Not allowed' }, 401);

    switch (body.event) {
      case 'welcome':
        return json(await welcome(db, body.user_id));
      case 'invite':
        return json(await invite(db, body.invite_id));
      case 'joined': {
        const inv = (await db.from('invites').select('project_id, editor_key').eq('id', body.invite_id).maybeSingle()).data;
        if (!inv) return json({ sent: false, status: 'skipped', message: 'Invite not found.' });
        return json(await joined(db, inv.project_id, { key: inv.editor_key }, `joined:${body.invite_id}`));
      }
      case 'member':
        return json(await joined(db, body.project_id, { userId: body.user_id }, `joined:${body.project_id}:${body.user_id}`));
      case 'notes-sent':
        return json(await notesSent(db, body.project_id));
      case 'nudge':
        return json(await nudgeCreator(db, body.version_id));
      case 'test-email': {
        // Previews of the product emails with sample data (name, or 'all'). Only the database can ask.
        const names = body.name === 'all' ? Object.keys(SAMPLES) : [String(body.name)];
        const out: Result[] = [];
        // A different subject every time, so Gmail doesn't fold a new test into the last one ("•••").
        const stamp = new Date().toLocaleTimeString('en-US', { timeZone: TIME_ZONE, hour: 'numeric', minute: '2-digit' });
        for (const n of names) {
          if (!SAMPLES[n]) return json({ error: `No sample for ${n}` }, 400);
          out.push(await send(db, { key: `test-email:${n}:${Date.now()}`, kind: 'test-sign-in', template: '', toUser: null, toEmail: String(body.to ?? ''), data: {}, raw: { ...SAMPLES[n], subject: `${SAMPLES[n].subject} · ${stamp}` } }));
        }
        return json(out);
      }
      case 'test-sign-in':
        // Preview of the Supabase sign-in code email before it goes live. Only the database can ask.
        return json(
          await send(db, { key: `test-sign-in:${Date.now()}`, kind: 'test-sign-in', template: '', toUser: null, toEmail: String(body.to ?? ''), data: {}, raw: SIGNIN_SAMPLE }),
        );
      default:
        return json({ error: `Unknown event: ${body.event}` }, 400);
    }
  } catch (e) {
    console.error('[email] error', e);
    return json({ sent: false, status: 'failed', message: String(e) }, 500);
  }
});
