/**
 * Versions + notes per project, shared by the review screen and its sheets
 * (sheets render above the screen, so they read from here, not from props).
 * Every change is saved to Supabase; the screen updates first.
 */
import { useEffect, useSyncExternalStore } from 'react';

import { isNetworkError } from '@/lib/errors';
import { onLive } from '@/lib/live';
import { isOffline } from '@/lib/net';
import { enqueue, getQueued, isQueued, newId, patchQueued, removeQueued, retryQueued, type NoteItem } from '@/lib/offline-queue';
import { fetchReview, type Note, type Version } from '@/lib/review';
import { onUserChange } from '@/lib/reset-caches';
import { supabase } from '@/lib/supabase';

/** A reply under a note (027): anyone on the project, any number, also after Fixed. */
export type Reply = { id: string; note_id: string; project_id: string; author_id: string | null; body: string; created_at: string; pending?: boolean };

export type ReviewData = { status: 'loading' | 'ready' | 'error'; versions: Version[]; notes: Note[]; replies: Reply[] };

const EMPTY: ReviewData = { status: 'loading', versions: [], notes: [], replies: [] };
const store = new Map<string, ReviewData>();
onUserChange(() => store.clear());
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((l) => l());
}

function set(id: string, next: ReviewData) {
  store.set(id, next);
  emit();
}

export function getReview(id: string) {
  return store.get(id) ?? EMPTY;
}

export function useReviewData(id: string | undefined) {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => (id ? getReview(id) : EMPTY),
  );
}

export async function loadReview(id: string) {
  const [res, replies] = await Promise.all([fetchReview(id), fetchReplies(id)]);
  if ('error' in res && res.error) {
    set(id, { ...getReview(id), status: getReview(id).versions.length ? 'ready' : 'error' });
    return;
  }
  const notes = res.notes ?? [];
  // Replies still on their way up stay on screen.
  const sending = getReview(id).replies.filter((r) => r.pending && !(replies ?? []).some((x) => x.id === r.id));
  set(id, { status: 'ready', versions: res.versions ?? [], notes: withQueued(id, notes), replies: replies ? [...replies, ...sending] : getReview(id).replies });
}

const REPLY_COLS = 'id, note_id, project_id, author_id, body, created_at';

/** All replies on this project, oldest first. Null if they couldn't load (keep what we have). */
async function fetchReplies(projectId: string): Promise<Reply[] | null> {
  const { data, error } = await supabase.from('note_replies').select(REPLY_COLS).eq('project_id', projectId).order('created_at');
  if (error) {
    // 027 not run yet, or offline: the notes still work without replies.
    if (__DEV__) console.warn('[replies] load failed:', error.message);
    return null;
  }
  return (data ?? []) as Reply[];
}

/** Replies under one note, oldest first. */
export function repliesFor(data: ReviewData, noteId: string) {
  return data.replies.filter((r) => r.note_id === noteId);
}

/**
 * Reply to a note. Shows at once, then saves. The id is made on the phone, so a retry
 * can't add it twice. Returns an error line, or null when it's saved.
 */
export async function addReply(projectId: string, noteId: string, body: string): Promise<string | null> {
  const text = body.trim();
  if (!text) return null;
  const { data: auth } = await supabase.auth.getUser();
  const me = auth.user?.id ?? null;
  const row: Reply = { id: newId(), note_id: noteId, project_id: projectId, author_id: me, body: text, created_at: new Date().toISOString(), pending: true };
  const cur = getReview(projectId);
  set(projectId, { ...cur, replies: [...cur.replies, row] });
  const { error } = await supabase.from('note_replies').insert({ id: row.id, note_id: noteId, project_id: projectId, body: text });
  const now = getReview(projectId);
  if (error && error.code !== '23505') {
    set(projectId, { ...now, replies: now.replies.filter((r) => r.id !== row.id) });
    return isNetworkError(error) ? "Couldn't send · check your connection" : "Couldn't send your reply · try again";
  }
  set(projectId, { ...now, replies: now.replies.map((r) => (r.id === row.id ? { ...r, pending: false } : r)) });
  return null;
}

/** Notes made offline that are still in the outbox stay on screen after a reload. */
function withQueued(projectId: string, notes: Note[]) {
  const have = new Set(notes.map((n) => n.id));
  const waiting = getQueued()
    .filter((q): q is NoteItem => q.kind === 'note' && q.projectId === projectId && !have.has(q.id))
    .map((q) => localNote(q.row, q.created_at, q.failed));
  return waiting.length ? [...notes, ...waiting].sort((a, b) => a.time_seconds - b.time_seconds) : notes;
}

function localNote(row: Record<string, unknown>, created_at: string, failed?: boolean): Note {
  const n = {
    end_seconds: null,
    status: 'draft',
    done: false,
    by_key: 'M',
    kind: 'text',
    drawing_svg: null,
    drawing_path: null,
    audio_path: null,
    image_path: null,
    link_url: null,
    reply_text: null,
    reply_by_key: null,
    spot_x: null,
    spot_y: null,
    ...row,
    created_at,
    pending: true,
    failed: !!failed,
  } as unknown as Note;
  return { ...n, time_seconds: Number(n.time_seconds), end_seconds: n.end_seconds == null ? null : Number(n.end_seconds) };
}

/* ---------- live (020): the other phone's new versions, notes and ticks ---------- */

let watchN = 0;
/**
 * While a project screen is open: new versions and notes from the other person arrive by
 * themselves, and a tick on one phone shows on the other. Leaves when the screen closes.
 */
export function useWatchReview(projectId: string | undefined) {
  useEffect(() => {
    if (!projectId) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const soon = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => loadReview(projectId), 250);
    };
    const mine = (versionId: string | undefined) => !!versionId && getReview(projectId).versions.some((v) => v.id === versionId);
    const ch = supabase
      .channel(`review-${projectId}-${++watchN}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'versions', filter: `project_id=eq.${projectId}` }, soon)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'notes' }, (e) => {
        const row = (e.eventType === 'DELETE' ? e.old : e.new) as Partial<Note> & { id?: string; version_id?: string };
        if (!mine(row.version_id)) return;
        if (e.eventType === 'UPDATE' && row.id && getReview(projectId).notes.some((n) => n.id === row.id)) {
          // A tick, a reply, a draft sent: change just that note, so nothing jumps.
          const { time_seconds, end_seconds, ...rest } = row;
          patchNote(projectId, row.id, {
            ...rest,
            ...(time_seconds !== undefined ? { time_seconds: Number(time_seconds) } : {}),
            ...(end_seconds !== undefined ? { end_seconds: end_seconds === null ? null : Number(end_seconds) } : {}),
          } as Partial<Note>);
          return;
        }
        soon();
      })
      // Replies (027): a new one from the other phone shows under its note.
      .on('postgres_changes', { event: '*', schema: 'public', table: 'note_replies', filter: `project_id=eq.${projectId}` }, (e) => {
        const cur = getReview(projectId);
        if (e.eventType === 'DELETE') {
          const gone = (e.old as Partial<Reply>).id;
          set(projectId, { ...cur, replies: cur.replies.filter((r) => r.id !== gone) });
          return;
        }
        const row = e.new as Reply;
        if (cur.replies.some((r) => r.id === row.id)) return;
        set(projectId, { ...cur, replies: [...cur.replies, row].sort((a, b) => a.created_at.localeCompare(b.created_at)) });
      })
      .subscribe();
    const off = onLive((ev) => {
      if (ev.kind === 'refresh') soon();
    });
    return () => {
      if (timer) clearTimeout(timer);
      supabase.removeChannel(ch);
      off();
    };
  }, [projectId]);
}

/* ---------- notes ---------- */

const NOTE_COLS =
  'id, version_id, time_seconds, end_seconds, body, kind, status, done, by_key, drawing_svg, drawing_path, audio_path, image_path, link_url, reply_text, reply_by_key, created_at';

/**
 * Save a note. It gets its id here (so a retry can't make two). Offline, or when the connection
 * drops on the way, it shows at once with "Waiting to send" and goes up when you're back.
 * Returns null only when the server refused it.
 */
export async function addNote(projectId: string, fields: Partial<Note> & { version_id: string; time_seconds: number; body: string }) {
  // getSession reads the phone's copy (works offline); getUser would ask the server.
  const { data: s } = await supabase.auth.getSession();
  const uid = s.session?.user.id;
  const row: Record<string, unknown> = { id: newId(), author_id: uid, status: 'draft', by_key: 'M', kind: 'text', ...fields };
  if (!isOffline()) {
    const res = await insertNote(row);
    if (res.note) {
      const note = { ...res.note, spot_x: fields.spot_x ?? null, spot_y: fields.spot_y ?? null };
      const cur = getReview(projectId);
      set(projectId, { ...cur, notes: [...cur.notes.filter((n) => n.id !== note.id), note].sort((a, b) => a.time_seconds - b.time_seconds) });
      return note;
    }
    if (!res.network || !uid) return null;
  }
  if (!uid) return null;
  // Offline: keep it in the outbox and show it now.
  const created_at = new Date().toISOString();
  enqueue({ kind: 'note', id: row.id as string, uid, projectId, row, created_at });
  const note = localNote(row, created_at);
  const cur = getReview(projectId);
  set(projectId, { ...cur, notes: [...cur.notes, note].sort((a, b) => a.time_seconds - b.time_seconds) });
  return note;
}

/** Insert one note row (with its own id). A second insert of the same id counts as sent. */
export async function insertNote(row: Record<string, unknown>): Promise<{ note: Note | null; network: boolean }> {
  let { data, error } = await supabase.from('notes').insert(row).select(NOTE_COLS).single<Note>();
  // 012 not run yet: save the note without the tap spot.
  if (error && error.code !== '23505' && !isNetworkError(error) && ('spot_x' in row || 'spot_y' in row)) {
    const { spot_x: _x, spot_y: _y, ...rest } = row;
    ({ data, error } = await supabase.from('notes').insert(rest).select(NOTE_COLS).single<Note>());
  }
  if (error?.code === '23505') {
    // Already there (an earlier try got through): read it back.
    ({ data, error } = await supabase.from('notes').select(NOTE_COLS).eq('id', row.id as string).single<Note>());
  }
  if (error || !data) return { note: null, network: isNetworkError(error) || isOffline() };
  const note = { ...data, time_seconds: Number(data.time_seconds), end_seconds: data.end_seconds === null ? null : Number(data.end_seconds) };
  return { note, network: false };
}

/** The outbox sent this note: it's a normal note now. */
export function noteSent(projectId: string, note: Note) {
  const cur = getReview(projectId);
  if (!cur.notes.some((n) => n.id === note.id)) return;
  const local = cur.notes.find((n) => n.id === note.id)!;
  // Changed on this phone while it was going up (sent, ticked, edited): keep that, and save it too.
  const later: Partial<Note> = {};
  for (const k of ['status', 'done', 'body', 'reply_text', 'reply_by_key'] as const) if (local[k] !== note[k]) (later as Record<string, unknown>)[k] = local[k];
  patchNote(projectId, note.id, { ...note, ...later, spot_x: local.spot_x ?? null, spot_y: local.spot_y ?? null, pending: false, failed: false });
  if (Object.keys(later).length) supabase.from('notes').update(later).eq('id', note.id).then(() => undefined);
}

/** The server refused a queued note: show "Couldn't send · tap to retry". */
export function noteFailed(projectId: string, id: string) {
  patchNote(projectId, id, { failed: true });
}

/** "Couldn't send · tap to retry" on a note. */
export function retryNote(projectId: string, id: string) {
  patchNote(projectId, id, { failed: false });
  retryQueued(id);
}

/** Change a note that's still in the outbox (it goes up with the change). */
function patchQueuedNote(projectId: string, id: string, fields: Partial<Note>) {
  const q = getQueued().find((x): x is NoteItem => x.kind === 'note' && x.id === id);
  if (!q) return false;
  const { pending: _p, failed: _f, ...cols } = fields;
  patchQueued(id, { row: { ...q.row, ...cols } } as Partial<NoteItem>);
  patchNote(projectId, id, cols);
  return true;
}

export async function updateNotes(projectId: string, ids: string[], fields: Partial<Note>) {
  // Notes still in the outbox take the change with them.
  const queued = ids.filter((i) => patchQueuedNote(projectId, i, fields));
  ids = ids.filter((i) => !queued.includes(i));
  if (!ids.length) return true;
  const cur = getReview(projectId);
  const before = cur.notes;
  set(projectId, { ...cur, notes: cur.notes.map((n) => (ids.includes(n.id) ? { ...n, ...fields } : n)) });
  const { error } = await supabase.from('notes').update(fields).in('id', ids);
  if (error) {
    set(projectId, { ...getReview(projectId), notes: before });
    return false;
  }
  return true;
}

/** Change one note's fields here only (no save); keeps every other note as it is now. */
function patchNote(projectId: string, id: string, fields: Partial<Note>) {
  const cur = getReview(projectId);
  set(projectId, { ...cur, notes: cur.notes.map((n) => (n.id === id ? { ...n, ...fields } : n)) });
}

/**
 * Tick or untick one note. Shows it at once, then saves `done`. A save that changes no row
 * (RLS) counts as failed: the note goes back and this returns false. `extra` (e.g. the
 * "Fixed in v4." reply) is saved after, best effort.
 */
export async function setNoteDone(projectId: string, id: string, done: boolean, extra: Partial<Note> = {}) {
  const before = getReview(projectId).notes.find((n) => n.id === id);
  if (!before) return false;
  if (patchQueuedNote(projectId, id, { ...extra, done })) return true;
  const old: Partial<Note> = { done: before.done };
  (Object.keys(extra) as (keyof Note)[]).forEach((k) => ((old as Record<string, unknown>)[k] = before[k]));
  patchNote(projectId, id, { ...extra, done });
  const { data, error } = await supabase.from('notes').update({ done }).eq('id', id).select('id');
  // Put it back only if nothing newer (another tap, a live update) changed it since.
  const stillOurs = () => getReview(projectId).notes.find((n) => n.id === id)?.done === done;
  if (error || !data?.length) {
    if (stillOurs()) patchNote(projectId, id, old);
    return false;
  }
  if (Object.keys(extra).length) {
    const r = await supabase.from('notes').update(extra).eq('id', id).select('id');
    if ((r.error || !r.data?.length) && stillOurs()) {
      const { done: _d, ...rest } = old;
      patchNote(projectId, id, rest);
    }
  }
  return true;
}

/** Hide now, delete for real after the Undo toast is gone. */
export function deleteNoteLater(projectId: string, id: string, delayMs = 3200) {
  const cur = getReview(projectId);
  const note = cur.notes.find((n) => n.id === id);
  set(projectId, { ...cur, notes: cur.notes.filter((n) => n.id !== id) });
  const timer = setTimeout(() => {
    if (isQueued(id)) removeQueued(id);
    else supabase.from('notes').delete().eq('id', id);
  }, delayMs);
  return () => {
    clearTimeout(timer);
    if (note) {
      const now = getReview(projectId);
      set(projectId, { ...now, notes: [...now.notes, note].sort((a, b) => a.time_seconds - b.time_seconds) });
    }
  };
}

/* ---------- views of the data (prototype p.drafts / p.all / p.pins) ---------- */

export function currentVersion(d: ReviewData) {
  return d.versions[d.versions.length - 1] ?? null;
}

export function versionNumber(d: ReviewData, versionId: string) {
  return d.versions.find((v) => v.id === versionId)?.number ?? 0;
}

/** Your unsent notes on the current version. */
export function drafts(d: ReviewData) {
  const cur = currentVersion(d);
  return cur ? d.notes.filter((n) => n.version_id === cur.id && n.status === 'draft' && n.by_key === 'M') : [];
}

/** Every sent note, all versions (not the editor's bare pins). */
export function sentNotes(d: ReviewData) {
  return d.notes.filter((n) => n.status === 'sent' && n.kind !== 'pin');
}

/** Pins on the timeline: your notes and the editor's pins on the current version. */
export function pins(d: ReviewData) {
  const cur = currentVersion(d);
  if (!cur) return [];
  return d.notes.filter((n) => n.version_id === cur.id && (n.by_key === 'M' || n.kind === 'pin')).map((n) => ({ id: n.id, t: n.time_seconds, by: n.by_key }));
}
