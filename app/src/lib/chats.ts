/**
 * Messages, Messenger style (prototype V.activity, 2c64f23): one chat per editor from the
 * real "messages" table, newest first. A chat is unread while its "sent a message"
 * activity is unread. Editors you work with are Chats; the ones you only asked about
 * (no project with them) go in the Marketplace folder.
 */
import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';

import type { Project } from '@/lib/projects';
import type { Activity, Message } from '@/lib/review';
import { supabase } from '@/lib/supabase';

export type Chat = { k: string; last: Message; unread: boolean; project: string | null; hired: boolean };

export function useChats(projects: Project[], activity: Activity[]) {
  const [msgs, setMsgs] = useState<Message[] | null>(null);
  const load = useCallback(async () => {
    const { data } = await supabase.from('messages').select('id, editor_key, from_me, body, created_at').order('created_at', { ascending: false });
    setMsgs((data as Message[]) ?? []);
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads the chats from Supabase once
    load();
  }, [load]);

  const byK = new Map<string, Message>();
  for (const m of msgs ?? []) if (!byK.has(m.editor_key)) byK.set(m.editor_key, m);
  const chats: Chat[] = [...byK.entries()].map(([k, last]) => {
    const withThem = projects.filter((p) => p.editor_keys.includes(k));
    return {
      k,
      last,
      unread: activity.some((a) => a.by_key === k && a.action === 'thread' && a.unread),
      project: withThem.find((p) => p.status === 'in_progress')?.name ?? withThem[0]?.name ?? null,
      hired: withThem.length > 0,
    };
  });
  return { loading: msgs === null, chats, reload: load };
}

/** Opening a chat reads its "sent a message" updates. */
export async function markChatRead(k: string) {
  await supabase.from('activity').update({ unread: false }).eq('by_key', k).eq('action', 'thread').eq('unread', true);
}

/** Tap a chat: open it, and mark it read. */
export function openChat(c: Chat, reloadActivity: () => void) {
  router.push(`/thread/${c.k}`);
  if (c.unread) markChatRead(c.k).then(reloadActivity);
}
