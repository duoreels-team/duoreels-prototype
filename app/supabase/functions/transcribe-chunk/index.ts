// Supabase Edge Function: transcribe-chunk
//
// Live captions while you record: the app sends a ~3 s piece of audio every few
// seconds and gets its words back. (Groq has no streaming speech-to-text, so the
// app sends small pieces instead.) The full recording is still transcribed once by
// "transcribe" when you stop — that one gives the exact text and times.
//
//   POST { audio: "<base64 m4a>", prompt?: "<last piece's words>", lang?: "auto" | "en" | "zh" … }
//   (with the signed-in user's token)
//   → { text }
//
// • Only signed-in users (the token is checked with Supabase Auth).
// • At most ~1 MB of audio, sent straight to Groq (nothing is stored).
// • About 30 pieces a minute per person; more → 429 and the app just waits.
// • No language is forced: English and Chinese both work. The previous piece's
//   words go in as Whisper's "prompt" so words across the border stay consistent.
// • The key lives ONLY in the Supabase secret GROQ_API_KEY — never in the app or in git.
//
// Deploy:  npx supabase functions deploy transcribe-chunk --project-ref tmdnakzbkwitdvxfjxpy

import { createClient } from 'npm:@supabase/supabase-js@2';

const GROQ_URL = 'https://api.groq.com/openai/v1/audio/transcriptions';
const MODEL = 'whisper-large-v3-turbo';
const MAX_BASE64 = 1_400_000; // ≈ 1 MB of audio
const PER_MINUTE = 30;

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
}

// Per-user calls in the last minute (kept in this function instance's memory).
const calls = new Map<string, number[]>();
function tooMany(user: string) {
  const now = Date.now();
  const recent = (calls.get(user) ?? []).filter((t) => now - t < 60_000);
  if (recent.length >= PER_MINUTE) {
    calls.set(user, recent);
    return true;
  }
  recent.push(now);
  calls.set(user, recent);
  return false;
}

// What Whisper tends to "hear" in silence; never show it as a caption.
const GHOSTS = [
  /^(thank you|thanks)( (so much|for watching))?[.!]*$/i,
  /^(you|bye)[.!]*$/i,
  /subtitles? (by|made)/i,
  /amara\.org/i,
  /(谢谢|感谢)(大家)?(观看|收看)/,
  /字幕(由|提供|志愿者)/,
  /请不吝点赞|订阅|转发|打赏/,
];

type WhisperSegment = { text: string; no_speech_prob?: number; avg_logprob?: number };

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Use POST' }, 405);

  const auth = req.headers.get('Authorization');
  if (!auth) return json({ error: 'Not signed in' }, 401);

  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: auth } },
    auth: { persistSession: false },
  });
  const { data: who } = await supabase.auth.getUser(auth.replace(/^Bearer\s+/i, ''));
  if (!who?.user) return json({ error: 'Not signed in' }, 401);

  let body: { audio?: unknown; prompt?: unknown; lang?: unknown };
  try {
    body = await req.json();
  } catch {
    return json({ error: 'Send { audio }' }, 400);
  }
  if (typeof body.audio !== 'string' || body.audio.length < 100) return json({ error: 'Send { audio }' }, 400);
  if (body.audio.length > MAX_BASE64) return json({ error: 'Too long · send about 3 seconds' }, 413);

  if (tooMany(who.user.id)) return json({ error: 'Slow down' }, 429);

  const key = Deno.env.get('GROQ_API_KEY');
  if (!key) return json({ error: 'Voice is not set up yet (GROQ_API_KEY)' }, 500);

  let bytes: Uint8Array;
  try {
    bytes = Uint8Array.from(atob(body.audio), (c) => c.charCodeAt(0));
  } catch {
    return json({ error: 'Audio must be base64' }, 400);
  }

  const form = new FormData();
  form.append('file', new File([bytes], 'chunk.m4a', { type: 'audio/mp4' }));
  form.append('model', MODEL);
  form.append('response_format', 'verbose_json');
  form.append('temperature', '0');
  if (typeof body.lang === 'string' && /^[a-z]{2}$/.test(body.lang)) form.append('language', body.lang);
  if (typeof body.prompt === 'string' && body.prompt.trim()) form.append('prompt', body.prompt.trim().slice(-200));

  const res = await fetch(GROQ_URL, { method: 'POST', headers: { Authorization: `Bearer ${key}` }, body: form });
  if (res.status === 429) return json({ error: 'Busy · try again in a moment' }, 429);
  if (!res.ok) {
    console.error('groq whisper chunk', res.status, await res.text());
    return json({ error: 'Transcription failed' }, 502);
  }

  const out = (await res.json()) as { text?: string; segments?: WhisperSegment[] };
  const text = (out.segments ?? [{ text: out.text ?? '' }])
    .filter((s) => (s.no_speech_prob ?? 0) < 0.6)
    .map((s) => String(s.text ?? '').trim())
    .filter((t) => t && !GHOSTS.some((g) => g.test(t)))
    .join(' ')
    .trim();

  return json({ text });
});
