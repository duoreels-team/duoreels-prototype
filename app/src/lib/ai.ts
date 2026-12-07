/**
 * AI text features (Groq, through the "write" Supabase function): AI write, Translate,
 * Tidy up, AI to-do list. Credits and the per-user limit are checked on the server.
 */
import { FunctionsHttpError } from '@supabase/supabase-js';

import { handleSessionExpired, isNetworkError } from '@/lib/errors';
import { isOffline } from '@/lib/net';
import { supabase } from '@/lib/supabase';

export type AiFail = 'signin' | 'credits' | 'busy' | 'setup' | 'bad' | 'offline' | 'rate';
export type AiMode = 'caption' | 'translate' | 'tidy' | 'todo' | 'brief';

/** The toast for each failure. */
export const AI_FAIL: Record<AiFail, string> = {
  signin: 'Please sign back in',
  credits: 'No AI credits left · get more in Me',
  busy: 'AI is busy · try again',
  setup: "AI isn't set up yet · deploy the write function",
  bad: 'AI is busy · try again',
  offline: 'You’re offline · AI works when you’re back',
  rate: 'Too many tries · wait a minute',
};

/**
 * Call the write function. Never throws and never navigates: it gives the answer, or why it
 * failed (the caller shows AI_FAIL[fail] as a toast). Credits are taken and given back on the
 * server. The real error goes to the console (Metro / Expo Go logs) as "[ai] …".
 */
export async function aiCall<T>(mode: AiMode, body: Record<string, unknown>): Promise<{ data: T; fail?: undefined } | { data?: undefined; fail: AiFail }> {
  if (isOffline()) return { fail: 'offline' };
  const fail = (f: AiFail) => {
    // Session gone: back to Sign in.
    if (f === 'signin') handleSessionExpired();
    return { fail: f } as const;
  };
  try {
    const { data, error } = await supabase.functions.invoke<T>('write', { body: { mode, ...body } });
    if (!error && data && typeof data === 'object') return { data };
    if (error instanceof FunctionsHttpError) {
      const status = error.context?.status;
      let b: { code?: AiFail; error?: string } | null = null;
      try {
        b = (await error.context.json()) as { code?: AiFail; error?: string };
      } catch {
        /* not JSON */
      }
      console.warn(`[ai] ${mode} failed`, status, b?.code ?? '', b?.error ?? '');
      if (b?.code && b.code in AI_FAIL) return fail(b.code);
      // 404: the function isn't deployed
      if (status === 404) return fail('setup');
      if (status === 401) return fail('signin');
      if (status === 429) return fail('rate');
      return fail('busy');
    }
    console.warn(`[ai] ${mode} failed`, error?.name ?? '', error?.message ?? 'empty answer');
    if (isNetworkError(error)) return fail('offline');
  } catch (e) {
    console.warn(`[ai] ${mode} threw`, e instanceof Error ? e.message : e);
    if (isNetworkError(e)) return fail('offline');
  }
  return fail('busy');
}

/* ---------- AI to-do list ---------- */

export type TodoType = 'cut' | 'timing' | 'text' | 'music' | 'color' | 'other';
export type TodoItem = { note_ids: string[]; time: number; end: number | null; task: string; type: TodoType };

/** Which notes a list was made from (same string as the write function's sigOf). */
export const sigOf = (notes: { id: string; body: string }[]) =>
  notes
    .map((n) => `${n.id}:${(n.body ?? '').length}`)
    .sort()
    .join(',');

/** True when the saved list already covers every note (no new or changed notes). */
export const covers = (sig: string, notes: { id: string; body: string }[]) => {
  const have = new Set(sig.split(','));
  return notes.every((n) => have.has(`${n.id}:${(n.body ?? '').length}`));
};

/** The saved list for this version, if there is one. */
export async function savedTodo(versionId: string) {
  const { data } = await supabase.from('note_todos').select('items, notes_sig').eq('version_id', versionId).maybeSingle();
  return (data as { items: TodoItem[]; notes_sig: string } | null) ?? null;
}
