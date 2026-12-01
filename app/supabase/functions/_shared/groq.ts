// Groq chat, shared by every AI text feature (write, translate, tidy, to-do).
//
// Groq is OpenAI-compatible: POST /openai/v1/chat/completions.
// The key lives ONLY in the Supabase secret GROQ_API_KEY (same one voice uses) —
// never in the app, .env, git, logs or chat.

/** The chat model. Swap it here only. Must be a PRODUCTION model on
 *  https://console.groq.com/docs/models (llama-3.3-70b-versatile was shut down 2026-08-16). */
export const GROQ_CHAT_MODEL = 'openai/gpt-oss-120b';

const URL = 'https://api.groq.com/openai/v1/chat/completions';
const TIMEOUT_MS = 20_000;

export class GroqError extends Error {
  constructor(
    /** 'setup' = no key · 'busy' = rate limited / down · 'timeout' · 'bad' = unusable answer */
    public code: 'setup' | 'busy' | 'timeout' | 'bad',
    message: string,
  ) {
    super(message);
  }
}

type Opts = {
  system: string;
  user: string;
  /** Ask for a JSON object (the prompt must describe it and say "JSON"). Returns the parsed object. */
  json?: boolean;
  maxTokens?: number;
  temperature?: number;
};

async function once(key: string, o: Opts) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    return await fetch(URL, {
      method: 'POST',
      signal: ctrl.signal,
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: GROQ_CHAT_MODEL,
        temperature: o.temperature ?? 0.4,
        max_completion_tokens: o.maxTokens ?? 1024,
        // gpt-oss thinks before answering; keep that short so answers are fast.
        reasoning_effort: 'low',
        ...(o.json ? { response_format: { type: 'json_object' } } : {}),
        messages: [
          { role: 'system', content: o.system },
          { role: 'user', content: o.user },
        ],
      }),
    });
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw new GroqError('timeout', 'Groq took longer than 20 s');
    throw new GroqError('busy', `Groq unreachable: ${(e as Error).message}`);
  } finally {
    clearTimeout(timer);
  }
}

/** One Groq chat call: 20 s timeout, one retry on 429 / 5xx. Text, or the parsed JSON object. */
export async function groqChat(o: Opts & { json: true }): Promise<Record<string, unknown>>;
export async function groqChat(o: Opts): Promise<string>;
export async function groqChat(o: Opts): Promise<string | Record<string, unknown>> {
  const key = Deno.env.get('GROQ_API_KEY');
  if (!key) throw new GroqError('setup', 'AI is not set up yet (GROQ_API_KEY)');

  let res = await once(key, o);
  if (res.status === 429 || res.status >= 500) {
    const wait = Math.min(4, Number(res.headers.get('retry-after')) || 1);
    await res.body?.cancel();
    await new Promise((r) => setTimeout(r, wait * 1000));
    res = await once(key, o);
  }
  if (!res.ok) {
    // Log the status and Groq's error message only — never the request or the key.
    const detail = await res.text().catch(() => '');
    console.error('groq', res.status, detail.slice(0, 300));
    throw new GroqError(res.status === 429 || res.status >= 500 ? 'busy' : 'bad', `Groq ${res.status}`);
  }
  const out = await res.json();
  const content = String(out.choices?.[0]?.message?.content ?? '').trim();
  if (!content) throw new GroqError('bad', 'Groq sent an empty answer');
  if (!o.json) return content;
  try {
    const parsed = JSON.parse(content);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not an object');
    return parsed as Record<string, unknown>;
  } catch {
    throw new GroqError('bad', 'Groq sent JSON we could not read');
  }
}
