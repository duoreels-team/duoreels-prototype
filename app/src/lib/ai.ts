/**
 * AI text features (Groq, through the "write" Supabase function): AI write, Translate,
 * Tidy up, AI to-do list. Credits and the per-user limit are checked on the server.
 */
import { FunctionsHttpError } from '@supabase/supabase-js';

import { supabase } from '@/lib/supabase';

export type AiFail = 'signin' | 'credits' | 'busy' | 'setup' | 'bad';

/** The toast for each failure. */
export const AI_FAIL: Record<AiFail, string> = {
  signin: 'Sign in again to use AI',
  credits: 'No AI credits left · get more in Me',
  busy: 'AI is busy · try again',
  setup: "AI isn't set up yet · deploy the write function",
  bad: 'AI is busy · try again',
};

/** Call the write function. Gives the answer, or why it failed. */
export async function aiCall<T>(mode: 'caption' | 'translate' | 'tidy' | 'todo', body: Record<string, unknown>): Promise<{ data: T; fail?: undefined } | { data?: undefined; fail: AiFail }> {
  const { data, error } = await supabase.functions.invoke<T>('write', { body: { mode, ...body } });
  if (!error && data) return { data };
  if (error instanceof FunctionsHttpError) {
    try {
      const b = (await error.context.json()) as { code?: AiFail };
      if (b.code && b.code in AI_FAIL) return { fail: b.code };
    } catch {
      /* not JSON */
    }
    // 404: the function isn't deployed
    if (error.context.status === 404) return { fail: 'setup' };
  }
  return { fail: 'busy' };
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
