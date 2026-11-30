/**
 * The editor view's Messages (prototype INB / isMk / openChat, 2edde01): the demo inbox in
 * ed-state as chat rows, the surnames the editor sees, and opening a chat (marks it read).
 */
import { router } from 'expo-router';

import type { Chat } from '@/lib/chats';
import { setEd, type EdMsg, type EdState } from '@/lib/ed-state';
import { person } from '@/lib/people';

/** prototype V.thread surname map ({…}[k] || ' Diaz'). */
export const ED_LAST: Record<string, string> = { L: 'Park', S: 'Kim', D: 'Ruiz', M: 'Chen', A: 'Brooks', R: 'Sato', T: 'Ng' };

export function edFullName(k: string) {
  return `${person(k).name} ${ED_LAST[k] ?? 'Diaz'}`;
}

/** Unread until the editor opens that person's chat. */
export const edUnread = (m: EdMsg, s: EdState) => !!m.u && !s.read[m.by];

/** An ED_INBOX entry in the shape ChatRow draws (pass time + lastName too). */
export function edChat(m: EdMsg, i: number, s: EdState): Chat {
  return {
    k: m.by,
    last: { id: `ed-${i}`, editor_key: m.by, from_me: false, body: m.t, created_at: '' },
    unread: edUnread(m, s),
    project: m.proj ?? null,
    hired: !m.mk,
  };
}

/** prototype openChat in the editor view: mark that person's chats read, open the thread. */
export function openEdChat(k: string) {
  setEd((s) => ({ read: { ...s.read, [k]: true } }));
  router.push(`/thread/${k}`);
}
