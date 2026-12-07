/**
 * The outbox: notes, messages and uploads made while offline (or that failed on the way up
 * because the connection dropped) wait here, saved on the phone, and go up by themselves when
 * the phone is back online, when the app comes back to the front, and when it starts.
 *
 *  • Saved in localStorage (SQLite on the phone, see lib/local-storage), one list for everyone
 *    signed in on this phone; an item only goes up for the account that made it (uid).
 *  • Every item carries a client-made id (a UUID), used as the row's id on the server, so
 *    sending the same item twice can never make two notes / messages / files.
 *  • Senders live in lib/offline-senders.ts (they need the stores; this file needs none).
 *
 * A sender answers 'done' (remove it), 'retry' (no connection: keep it, try later) or
 * 'failed' (the server said no: keep it, shown as "Couldn't send · tap to retry").
 */
import '@/lib/local-storage';

import * as Crypto from 'expo-crypto';
import { AppState, Platform } from 'react-native';
import { useSyncExternalStore } from 'react';

import { isOffline, onBackOnline } from '@/lib/net';
import { supabase } from '@/lib/supabase';

type Base = { id: string; uid: string; created_at: string; failed?: boolean };

export type DmItem = Base & { kind: 'dm'; to: string; body: string };
export type NoteItem = Base & { kind: 'note'; projectId: string; row: Record<string, unknown> };
export type FileItem = Base & {
  kind: 'file';
  projectId: string;
  fileKind: 'clip' | 'reference';
  name: string;
  /** A copy in the app's documents folder (so it survives a restart); the original on the web. */
  uri: string;
  mimeType: string;
  size: number | null;
  duration: number | null;
  isVideo: boolean;
  byName: string;
};
export type QueueItem = DmItem | NoteItem | FileItem;
export type SendResult = { state: 'done'; data?: unknown } | { state: 'retry' } | { state: 'failed' };
type Sender<T extends QueueItem> = (item: T) => Promise<SendResult>;

const KEY = 'duoreels-outbox-v1';

export const newId = () => Crypto.randomUUID();

function readAll(): QueueItem[] {
  try {
    const raw = globalThis.localStorage?.getItem(KEY);
    const list = raw ? (JSON.parse(raw) as QueueItem[]) : [];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

let items: QueueItem[] = readAll();
const listeners = new Set<() => void>();
const doneListeners = new Set<(item: QueueItem, data: unknown) => void>();
const senders: Partial<Record<QueueItem['kind'], Sender<QueueItem>>> = {};

function save() {
  try {
    globalThis.localStorage?.setItem(KEY, JSON.stringify(items));
  } catch (e) {
    console.warn('[outbox] save failed', e);
  }
  listeners.forEach((l) => l());
}

export function registerSender<K extends QueueItem['kind']>(kind: K, send: Sender<Extract<QueueItem, { kind: K }>>) {
  senders[kind] = send as Sender<QueueItem>;
}

export function enqueue(item: QueueItem) {
  items = [...items.filter((x) => x.id !== item.id), item];
  save();
  scheduleFlush(1500);
}

export function patchQueued(id: string, patch: Partial<QueueItem>) {
  if (!items.some((x) => x.id === id)) return false;
  items = items.map((x) => (x.id === id ? ({ ...x, ...patch } as QueueItem) : x));
  save();
  return true;
}

export function removeQueued(id: string) {
  items = items.filter((x) => x.id !== id);
  save();
}

export function getQueued() {
  return items;
}

export function isQueued(id: string) {
  return items.some((x) => x.id === id);
}

/** Every item waiting (re-renders when the outbox changes). */
export function useQueue() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => items,
  );
}

/** Called when an item went up: (item, whatever its sender returned, e.g. the new row). */
export function onQueueDone(cb: (item: QueueItem, data: unknown) => void) {
  doneListeners.add(cb);
  return () => {
    doneListeners.delete(cb);
  };
}

/** Try a refused item again. */
export function retryQueued(id: string) {
  patchQueued(id, { failed: false });
  flushQueue();
}

/* ---------- sending ---------- */

let flushing: Promise<void> | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;

function scheduleFlush(ms: number) {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    flushQueue();
  }, ms);
}

export function flushQueue(): Promise<void> {
  if (flushing) return flushing;
  flushing = (async () => {
    try {
      if (isOffline()) return;
      const { data } = await supabase.auth.getSession();
      const uid = data.session?.user.id;
      if (!uid) return;
      // Oldest first; one at a time so a chat stays in order.
      for (const item of [...items]) {
        if (item.uid !== uid || item.failed || !items.some((x) => x.id === item.id)) continue;
        const send = senders[item.kind];
        if (!send) continue;
        let res: SendResult;
        try {
          res = await send(item);
        } catch (e) {
          console.warn('[outbox] send threw', item.kind, e instanceof Error ? e.message : e);
          res = { state: 'retry' };
        }
        if (res.state === 'done') {
          removeQueued(item.id);
          doneListeners.forEach((l) => l(item, res.data));
        } else if (res.state === 'failed') {
          patchQueued(item.id, { failed: true });
        } else {
          // The connection is gone again: stop, try later.
          scheduleFlush(20000);
          return;
        }
      }
    } finally {
      flushing = null;
    }
  })();
  return flushing;
}

let started = false;
/** Once (startOfflineQueue in lib/offline-senders): send when back online, when the app comes to the front, and now. */
export function startQueueTriggers() {
  if (started) return;
  started = true;
  onBackOnline(() => scheduleFlush(800));
  if (Platform.OS !== 'web') AppState.addEventListener('change', (s) => s === 'active' && scheduleFlush(800));
  supabase.auth.onAuthStateChange((event) => {
    if (event === 'INITIAL_SESSION' || event === 'SIGNED_IN') scheduleFlush(1500);
  });
  scheduleFlush(2000);
}
