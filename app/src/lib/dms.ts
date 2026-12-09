/**
 * Real direct messages between two people (018): a creator messages a real editor they
 * found in the Marketplace, the editor answers from Messages. Only the two of them can
 * read it, and new messages arrive live. (The demo account's sample chats stay in
 * public.messages, keyed by the prototype's letters.)
 */
import type { Message } from '@/lib/review';
import { rememberPerson } from '@/lib/people';
import { supabase } from '@/lib/supabase';

/** One row of public.dms. */
export type DmRow = { id: string; sender_id: string; recipient_id: string; body: string; created_at: string; read_at: string | null };

/** One chat in my list (dm_threads): the other person, their newest message, unread count. */
export type DmThread = {
  other: string;
  name: string | null;
  avatar_url: string | null;
  body: string;
  from_me: boolean;
  created_at: string;
  unread: number;
  /** I wrote first: I'm the creator who reached out. Otherwise they found me (editor side). */
  started_by_me: boolean;
};

/** A DM in the shape the chat screen draws (editor_key = the other person's id). */
export function dmToMessage(row: { id: string; body: string; created_at: string; from_me: boolean }, other: string): Message {
  return { id: row.id, editor_key: other, from_me: row.from_me, body: row.body, created_at: row.created_at };
}

/** Throws when it couldn't load (the Messages list shows Try again). */
export async function loadDmThreads(): Promise<DmThread[]> {
  const { data, error } = await supabase.rpc('dm_threads');
  if (error) throw error;
  const rows = (data as DmThread[] | null) ?? [];
  for (const r of rows) rememberPerson(r.other, r.name || 'Someone', r.avatar_url, undefined, true);
  return rows;
}

/** Every message with one person, oldest first; null if you can't message them. Throws when it couldn't load. */
export async function loadDm(other: string): Promise<Message[] | null> {
  const { data, error } = await supabase.rpc('dm_thread', { p_other: other });
  if (error) throw error;
  if (!data) return null;
  const d = data as { name: string | null; avatar_url: string | null; msgs: { id: string; from_me: boolean; body: string; created_at: string }[] };
  rememberPerson(other, d.name || 'Someone', d.avatar_url, undefined, true);
  return d.msgs.map((m) => dmToMessage(m, other));
}

/**
 * Send one message. `id` (made on the phone) makes it safe to retry: the server gives back the
 * same message instead of adding a second one (026). Before 026 is run, it falls back to the
 * old send_dm without the id.
 */
export async function sendDm(other: string, body: string, id?: string) {
  let { data, error } = await supabase.rpc('send_dm', id ? { p_to: other, p_body: body, p_id: id } : { p_to: other, p_body: body });
  if (id && error && (error.code === 'PGRST202' || /could not find the function/i.test(error.message ?? ''))) {
    ({ data, error } = await supabase.rpc('send_dm', { p_to: other, p_body: body }));
  }
  return { row: (data as DmRow | null) ?? null, error };
}

export async function markDmRead(other: string) {
  await supabase.rpc('dm_mark_read', { p_other: other });
}

let channelN = 0;
/** New messages to or from me, live. Returns the unsubscribe. */
export function onDm(cb: (row: DmRow) => void) {
  const ch = supabase
    .channel(`dms-${++channelN}`)
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'dms' }, (p) => cb(p.new as DmRow))
    .subscribe();
  return () => {
    supabase.removeChannel(ch);
  };
}
