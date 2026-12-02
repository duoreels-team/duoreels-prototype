// Supabase Edge Function: write
//
// Every AI text feature, on Groq (model: GROQ_CHAT_MODEL in ../_shared/groq.ts).
// Nothing is pre-written: the app only calls this when you tap a button.
//
//   { mode: "caption", projectId?, name, type, brief }   → { caption, hashtags }     AI write (Post)
//   { mode: "translate", projectId?, text, to }          → { text }                  Translate (Post)
//   { mode: "tidy", projectId?, notes: [{id,time,text}] } → { notes: [{id,text}] }    Tidy up (creator's drafts)
//   { mode: "todo", projectId, versionId }               → { items, cached }         AI to-do list (editor)
//   { mode: "brief", text, name, type, refs, clips }     → { brief, draft }          The brief ✨ (New project)
//
// Every call: you must be signed in; credits are taken on the server (public.ai_spend,
// 014_ai_groq.sql + 015_ai_brief.sql: limit per user, SVIP free) and given back if the AI fails.
// Errors: { error, code: "signin" | "credits" | "busy" | "setup" | "bad" }.
//
// Key: Supabase secret GROQ_API_KEY only (same as voice). SUPABASE_URL, SUPABASE_ANON_KEY and
// SUPABASE_SERVICE_ROLE_KEY are provided by Supabase on the server.
// Deploy: npx supabase functions deploy write --project-ref tmdnakzbkwitdvxfjxpy --use-api

import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';

import { groqChat, GroqError } from '../_shared/groq.ts';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

type Code = 'signin' | 'credits' | 'busy' | 'setup' | 'bad';

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
}
const fail = (code: Code, error: string, status: number) => json({ error, code }, status);

const str = (v: unknown, max: number) => String(v ?? '').slice(0, max);
const uuid = (v: unknown) => (typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v) ? v : null);
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/** Timecodes written inside a note ("0:12", "1:05") must survive any rewrite. */
const timecodes = (s: string) => (s.match(/\b\d{1,2}:\d{2}\b/g) ?? []).sort().join(' ');

/* ---------- credits: take before, give back on failure ---------- */

type Action = 'ai_write' | 'translate' | 'tidy' | 'todo' | 'brief';

async function spend(db: SupabaseClient, action: Action, project: string | null) {
  const { data, error } = await db.rpc('ai_spend', { p_action: action, p_project: project });
  if (error) {
    console.error('ai_spend', error.code, error.message);
    throw new GroqError('setup', 'Run 014_ai_groq.sql and 015_ai_brief.sql in Supabase first');
  }
  const r = data as { ok: boolean; reason?: string; usage?: string };
  if (!r.ok) {
    const e = new GroqError('busy', r.reason ?? 'busy');
    (e as GroqError & { reason?: string }).reason = r.reason;
    throw e;
  }
  return r.usage ?? null;
}

async function refund(usage: string | null) {
  if (!usage) return;
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!key) return;
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, key, { auth: { persistSession: false } });
  const { error } = await admin.rpc('ai_refund', { p_usage: usage });
  if (error) console.error('ai_refund', error.message);
}

/** Take the credits, run the AI, give the credits back if it throws. */
async function charged<T>(db: SupabaseClient, action: Action, project: string | null, run: () => Promise<T>) {
  const usage = await spend(db, action, project);
  try {
    return await run();
  } catch (e) {
    await refund(usage);
    throw e;
  }
}

/* ---------- AI write + Translate ---------- */

async function caption(body: Record<string, unknown>) {
  const out = await groqChat({
    json: true,
    temperature: 0.7,
    maxTokens: 600,
    system:
      'You write short social captions for vertical videos (TikTok, Reels, Shorts). One or two sentences, friendly, no hype words, at most one emoji. Then 2–4 relevant lowercase hashtags. ' +
      'Reply only with JSON: {"caption": string, "hashtags": string} where hashtags are space-separated and each starts with #.',
    user: `Video title: ${str(body.name, 120)}\nType: ${str(body.type, 40)}\nBrief: ${str(body.brief, 1000) || '(none)'}`,
  });
  const c = String(out.caption ?? '').trim();
  if (!c) throw new GroqError('bad', 'No caption');
  return { caption: c, hashtags: String(out.hashtags ?? '').trim() };
}

async function translate(body: Record<string, unknown>) {
  const text = str(body.text, 2000);
  const to = str(body.to ?? 'Simplified Chinese', 40);
  const out = await groqChat({
    json: true,
    temperature: 0.2,
    maxTokens: 1500,
    system:
      `Translate the user's social caption into ${to}. Rules: keep every line break exactly where it is (same number of lines); keep every emoji as it is; ` +
      `keep hashtags as hashtags on the same line — # followed by a natural ${to} tag with no spaces; translate nothing else into the text, add nothing, explain nothing. ` +
      'Reply only with JSON: {"text": string}.',
    user: text,
  });
  const t = String(out.text ?? '').trim();
  if (!t) throw new GroqError('bad', 'No translation');
  return { text: t };
}

/* ---------- The brief (New project ✨) ---------- */

async function brief(body: Record<string, unknown>) {
  const text = str(body.text, 3000).trim();
  const name = str(body.name, 120);
  const type = str(body.type, 40);
  const refs = Math.max(0, Math.min(20, Number(body.refs) || 0));
  const clips = Math.max(0, Math.min(50, Number(body.clips) || 0));
  const shape =
    'Format: a few short lines, each starting with a label, only for what applies — Length, Feel, Must have, Avoid, Music, Captions (in Chinese: 时长, 感觉, 必须有, 不要, 音乐, 字幕). ' +
    'No title, no greeting, no markdown, no bullets, no emojis. At most 6 lines. ';
  const out = text
    ? await groqChat({
        json: true,
        temperature: 0.2,
        maxTokens: 900,
        system:
          'You turn a video creator\'s rough brief (typed or spoken, may be messy) into a short, clear brief for their video editor. ' +
          'Keep ONLY the creator\'s own points, organised; never add a point, number, style or request they did not say; drop filler words. ' +
          'Write in the SAME language as the creator (Chinese stays Chinese, English stays English). Keep numbers, names and timecodes exactly. ' +
          shape +
          'Reply only with JSON: {"brief": string} using \\n between lines.',
        user: text,
      })
    : await groqChat({
        json: true,
        temperature: 0.4,
        maxTokens: 700,
        system:
          'Draft a starting brief for a vertical short video (TikTok / Reels) that the creator will edit. You only know the project name, its type and how many clips and references they added. ' +
          'Keep it general and safe to edit: suggest a sensible length and feel for that type, and leave choices to the creator with a short question in brackets, e.g. "Music: [your pick?]". ' +
          'Do not invent facts about the footage (people, places, products). Write in the language of the project name if it is not English, otherwise English. ' +
          shape +
          'Reply only with JSON: {"brief": string} using \\n between lines.',
        user: JSON.stringify({ name, type, clips, references: refs }),
      });
  const b = String(out.brief ?? '')
    .replace(/\r/g, '')
    .split('\n')
    .map((l) => l.replace(/^\s*[-*•]\s*/, '').trimEnd())
    .filter((l) => l.trim())
    .slice(0, 8)
    .join('\n')
    .trim();
  if (!b) throw new GroqError('bad', 'No brief');
  return { brief: b.slice(0, 1200), draft: !text };
}

/* ---------- Tidy up (the creator's draft notes) ---------- */

type DraftIn = { id: string; time: number; text: string };

async function tidy(body: Record<string, unknown>) {
  const notes: DraftIn[] = (Array.isArray(body.notes) ? body.notes : [])
    .slice(0, 40)
    .map((n: Record<string, unknown>) => ({ id: str(n?.id, 64), time: Number(n?.time) || 0, text: str(n?.text, 600) }))
    .filter((n) => n.id && n.text.trim());
  if (!notes.length) return { notes: [] };
  // An unreadable answer throws: the credits go back and the app keeps every original.
  const out = await groqChat({
    json: true,
    temperature: 0.2,
    maxTokens: 2000,
    system:
      'You tidy a video creator\'s review notes for their editor. Rewrite each note so it is short, clear and actionable, one sentence, ' +
      'like "Cut the intro to about 3 s." Rules: write in the SAME language as that note; keep the same meaning; never add a request the note did not make; ' +
      'keep any timecodes, numbers and names exactly; no greetings, no "please", no emojis. ' +
      'Reply only with JSON: {"notes": [{"id": string, "text": string}]} with one entry per input note, same ids.',
    user: JSON.stringify(notes.map((n) => ({ id: n.id, at: mmss(n.time), text: n.text }))),
  });
  const got = new Map<string, string>();
  for (const r of Array.isArray(out.notes) ? out.notes : []) {
    const id = str((r as Record<string, unknown>)?.id, 64);
    const text = str((r as Record<string, unknown>)?.text, 400).trim();
    if (id && text) got.set(id, text);
  }
  // Anything missing, empty, or that lost a timecode keeps the original text.
  return {
    notes: notes.map((n) => {
      const t = got.get(n.id);
      return { id: n.id, text: t && timecodes(t) === timecodes(n.text) ? t : n.text };
    }),
  };
}

/* ---------- AI to-do list (the editor) ---------- */

const TYPES = ['cut', 'timing', 'text', 'music', 'color', 'other'] as const;
type Item = { note_ids: string[]; time: number; end: number | null; task: string; type: (typeof TYPES)[number] };
type NoteRow = {
  id: string;
  version_id: string;
  time_seconds: number;
  end_seconds: number | null;
  body: string;
  kind: string;
  done: boolean;
  link_url: string | null;
  image_path: string | null;
  drawing_path: string | null;
  drawing_svg: string | null;
};

/** Which notes a list was made from. The app computes the same string (src/lib/ai.ts). */
export const sigOf = (notes: { id: string; body: string }[]) =>
  notes
    .map((n) => `${n.id}:${(n.body ?? '').length}`)
    .sort()
    .join(',');
const covered = (cachedSig: string, notes: { id: string; body: string }[]) => {
  const have = new Set(cachedSig.split(','));
  return notes.every((n) => have.has(`${n.id}:${(n.body ?? '').length}`));
};

async function todo(db: SupabaseClient, body: Record<string, unknown>) {
  const projectId = uuid(body.projectId);
  const versionId = uuid(body.versionId);
  if (!projectId || !versionId) throw new GroqError('bad', 'Missing project');

  // Read the notes ourselves (as you, through RLS), so the list only uses what was really sent.
  const { data: vs, error: ve } = await db.from('versions').select('id').eq('project_id', projectId);
  if (ve) throw new GroqError('bad', ve.message);
  const ids = (vs ?? []).map((v: { id: string }) => v.id);
  if (!ids.includes(versionId)) throw new GroqError('bad', 'Not your project');
  const { data: rows, error: ne } = await db
    .from('notes')
    .select('id, version_id, time_seconds, end_seconds, body, kind, done, link_url, image_path, drawing_path, drawing_svg')
    .in('version_id', ids)
    .eq('status', 'sent')
    .eq('by_key', 'M')
    .neq('kind', 'pin');
  if (ne) throw new GroqError('bad', ne.message);
  // This version's notes, plus earlier ones that are still open (same list the editor sees).
  const notes = ((rows ?? []) as NoteRow[])
    .filter((n) => n.version_id === versionId || !n.done)
    .map((n) => ({ ...n, time_seconds: Number(n.time_seconds) || 0, end_seconds: n.end_seconds == null ? null : Number(n.end_seconds) }))
    .sort((a, b) => a.time_seconds - b.time_seconds)
    .slice(0, 80);
  if (!notes.length) return { items: [], cached: true };

  const { data: cache } = await db.from('note_todos').select('items, notes_sig').eq('version_id', versionId).maybeSingle();
  if (cache && covered(cache.notes_sig, notes)) return { items: cache.items, cached: true };

  const items = await charged(db, 'todo', projectId, async () => {
    const out = await groqChat({
      json: true,
      temperature: 0.2,
      maxTokens: 3000,
      system:
        "You turn a video creator's review notes into a to-do checklist for their editor. " +
        'One clear action per item, starting with a verb ("Cut the intro to about 3 s"). Merge notes that ask for the same change into one item that lists all their ids. ' +
        'Never invent a change the notes do not ask for. Write in the same language as the notes. Keep timecodes and numbers exactly. ' +
        'A note with no words but a drawing, picture or link becomes e.g. "Check Maya\'s drawing" / "Look at the reference picture" / "Open the reference link". ' +
        `type is one of: ${TYPES.join(', ')} (cut = trim, remove or reorder shots; timing = hold longer, speed, pace; text = captions or titles on screen; music = music, sound, voice level; color = colour, light, look). ` +
        'Reply only with JSON: {"items": [{"note_ids": [string], "task": string, "type": string}]}. Every note id must appear in exactly one item.',
      user: JSON.stringify(
        notes.map((n) => ({
          id: n.id,
          at: mmss(n.time_seconds),
          ...(n.end_seconds != null ? { to: mmss(n.end_seconds) } : {}),
          kind: n.link_url ? 'link' : n.kind,
          text: str(n.body, 600),
          ...(n.drawing_path || n.drawing_svg ? { has_drawing: true } : {}),
          ...(n.image_path ? { has_picture: true } : {}),
          ...(n.link_url ? { link: str(n.link_url, 200) } : {}),
        })),
      ),
    });
    return checkItems(out, notes);
  });

  const { error: se } = await db
    .from('note_todos')
    .upsert({ version_id: versionId, project_id: projectId, items, notes_sig: sigOf(notes), updated_at: new Date().toISOString() });
  if (se) console.error('note_todos', se.message);
  return { items, cached: false };
}

/** Keep only real note ids; times come from the notes, never from the AI; nothing left out. */
function checkItems(out: Record<string, unknown>, notes: NoteRow[]): Item[] {
  const byId = new Map(notes.map((n) => [n.id, n]));
  const used = new Set<string>();
  const items: Item[] = [];
  for (const r of Array.isArray(out.items) ? out.items : []) {
    const x = r as Record<string, unknown>;
    const nids = (Array.isArray(x?.note_ids) ? x.note_ids : [])
      .map((i) => String(i))
      .filter((i) => byId.has(i) && !used.has(i));
    const task = str(x?.task, 240).trim();
    if (!nids.length || !task) continue;
    nids.forEach((i) => used.add(i));
    const ns = nids.map((i) => byId.get(i)!);
    const ends = ns.map((n) => n.end_seconds).filter((e): e is number => e != null);
    items.push({
      note_ids: nids,
      time: Math.min(...ns.map((n) => n.time_seconds)),
      end: ends.length ? Math.max(...ends) : null,
      task,
      type: (TYPES as readonly string[]).includes(String(x?.type)) ? (x.type as Item['type']) : 'other',
    });
  }
  // A note the AI skipped still gets its own item, in its own words.
  for (const n of notes) {
    if (used.has(n.id)) continue;
    const words = n.body.trim() || (n.link_url ? 'Open the reference link' : n.image_path ? 'Look at the reference picture' : 'Check the drawing');
    items.push({ note_ids: [n.id], time: n.time_seconds, end: n.end_seconds, task: words, type: 'other' });
  }
  return items.sort((a, b) => a.time - b.time);
}

/* ---------- the door ---------- */

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Use POST' }, 405);
  const auth = req.headers.get('Authorization');
  if (!auth) return fail('signin', 'Not signed in', 401);

  // As you: RLS applies, auth.uid() is you.
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: auth } },
    auth: { persistSession: false },
  });
  const { data: who } = await db.auth.getUser(auth.replace(/^Bearer\s+/i, ''));
  if (!who?.user) return fail('signin', 'Not signed in', 401);

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return fail('bad', 'Send JSON', 400);
  }
  const project = uuid(body.projectId);

  try {
    switch (body.mode) {
      case 'caption':
        return json(await charged(db, 'ai_write', project, () => caption(body)));
      case 'translate':
        if (!str(body.text, 2000).trim()) return fail('bad', 'Nothing to translate', 400);
        return json(await charged(db, 'translate', project, () => translate(body)));
      case 'tidy':
        return json(await charged(db, 'tidy', project, () => tidy(body)));
      case 'todo':
        return json(await todo(db, body));
      case 'brief':
        return json(await charged(db, 'brief', project, () => brief(body)));
      default:
        return fail('bad', 'Unknown mode', 400);
    }
  } catch (e) {
    if (e instanceof GroqError) {
      const reason = (e as GroqError & { reason?: string }).reason;
      if (reason === 'credits') return fail('credits', 'No AI credits left', 402);
      if (reason === 'signin') return fail('signin', 'Not signed in', 401);
      if (e.code === 'setup') return fail('setup', e.message, 500);
      if (e.code === 'busy' || e.code === 'timeout') return fail('busy', 'AI is busy · try again', 503);
      return fail('bad', 'AI failed', 502);
    }
    console.error('write', (e as Error).message);
    return fail('bad', 'AI failed', 502);
  }
});
