/**
 * Messages, Messenger style (prototype V.activity, 2c64f23): one chat per editor from the
 * real "messages" table, newest first. A chat is unread while its "sent a message"
 * activity is unread. Editors you work with are Chats; the ones you only asked about
 * (no project with them) go in the Marketplace folder.
 */
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';

import { loadDmThreads, onDm, type DmThread } from '@/lib/dms';
import { useLive } from '@/lib/live';
import { onBackOnline } from '@/lib/net';
import { isRealKey } from '@/lib/people';
import type { Project } from '@/lib/projects';
import type { Activity, Message } from '@/lib/review';
import { supabase } from '@/lib/supabase';

export type Chat = { k: string; last: Message; unread: boolean; project: string | null; hired: boolean };

/**
 * side: which view is asking. Real chats (018) go to the creator view when you wrote first
 * (you reached out to an editor), and to the editor view when they found you.
 */
export function useChats(projects: Project[], activity: Activity[], side: 'creator' | 'editor' = 'creator') {
  const [msgs, setMsgs] = useState<Message[] | null>(null);
  const [dms, setDms] = useState<DmThread[] | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(async () => {
    try {
      const [{ data, error }, real] = await Promise.all([
        supabase.from('messages').select('id, editor_key, from_me, body, created_at').order('created_at', { ascending: false }),
        loadDmThreads(),
      ]);
      if (error) throw error;
      setMsgs((data as Message[]) ?? []);
      setDms(real);
      setFailed(false);
    } catch (e) {
      console.warn('[chats] load failed', e instanceof Error ? e.message : e);
      // Keep what's on screen; only an empty list turns into "Couldn't load".
      setFailed(true);
    }
  }, []);
  // Reload whenever Messages comes back into view (you may have read a chat), and live on new messages.
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );
  useEffect(() => onDm(() => load()), [load]);
  useLive('refresh', () => load());
  useEffect(() => onBackOnline(() => load()), [load]);

  const withThem = (k: string) => projects.filter((p) => p.editor_keys.includes(k) || p.owner_id === k);
  const about = (k: string) => {
    const w = withThem(k);
    return { project: w.find((p) => p.status === 'in_progress')?.name ?? w[0]?.name ?? null, hired: w.length > 0 };
  };

  const byK = new Map<string, Message>();
  for (const m of msgs ?? []) if (!byK.has(m.editor_key)) byK.set(m.editor_key, m);
  const sample: Chat[] = side === 'editor' ? [] : [...byK.entries()].map(([k, last]) => ({
    k,
    last,
    unread: activity.some((a) => a.by_key === k && a.action === 'thread' && a.unread),
    ...about(k),
  }));
  const real: Chat[] = (dms ?? [])
    .filter((t) => (side === 'creator' ? t.started_by_me : !t.started_by_me))
    .map((t) => ({
      k: t.other,
      last: { id: `dm-${t.other}`, editor_key: t.other, from_me: t.from_me, body: t.body, created_at: t.created_at },
      unread: t.unread > 0,
      ...about(t.other),
    }));
  const chats = [...real, ...sample].sort((a, b) => (b.last.created_at || '').localeCompare(a.last.created_at || ''));
  const empty = msgs === null || dms === null;
  return { loading: empty && !failed, error: empty && failed, chats, reload: load };
}

/** Opening a chat reads its "sent a message" updates. */
export async function markChatRead(k: string) {
  await supabase.from('activity').update({ unread: false }).eq('by_key', k).eq('action', 'thread').eq('unread', true);
}

/** Tap a chat: open it, and mark it read. */
export function openChat(c: Chat, reloadActivity: () => void) {
  router.push(`/thread/${c.k}`);
  // Real chats are marked read by the chat screen itself (018).
  if (c.unread && !isRealKey(c.k)) markChatRead(c.k).then(reloadActivity);
}
