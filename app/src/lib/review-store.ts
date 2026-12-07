/**
 * Versions + notes per project, shared by the review screen and its sheets
 * (sheets render above the screen, so they read from here, not from props).
 * Every change is saved to Supabase; the screen updates first.
 */
import { useEffect, useSyncExternalStore } from 'react';

import { onLive } from '@/lib/live';
import { fetchReview, type Note, type Version } from '@/lib/review';
import { onUserChange } from '@/lib/reset-caches';
import { supabase } from '@/lib/supabase';

export type ReviewData = { status: 'loading' | 'ready' | 'error'; versions: Version[]; notes: Note[] };

const EMPTY: ReviewData = { status: 'loading', versions: [], notes: [] };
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
  const res = await fetchReview(id);
  if ('error' in res && res.error) {
    set(id, { ...getReview(id), status: getReview(id).versions.length ? 'ready' : 'error' });
    return;
  }
  set(id, { status: 'ready', versions: res.versions ?? [], notes: res.notes ?? [] });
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

export async function addNote(projectId: string, fields: Partial<Note> & { version_id: string; time_seconds: number; body: string }) {
  const { data: user } = await supabase.auth.getUser();
  const row = { author_id: user.user?.id, status: 'draft', by_key: 'M', kind: 'text', ...fields };
  let { data, error } = await supabase.from('notes').insert(row).select(NOTE_COLS).single<Note>();
  // 012 not run yet: save the note without the tap spot.
  if (error && ('spot_x' in fields || 'spot_y' in fields)) {
    const { spot_x: _x, spot_y: _y, ...rest } = row as typeof row & { spot_x?: number; spot_y?: number };
    ({ data, error } = await supabase.from('notes').insert(rest).select(NOTE_COLS).single<Note>());
  }
  if (error || !data) return null;
  data = { ...data, spot_x: fields.spot_x ?? null, spot_y: fields.spot_y ?? null };
  const note = { ...data, time_seconds: Number(data.time_seconds), end_seconds: data.end_seconds === null ? null : Number(data.end_seconds) };
  const cur = getReview(projectId);
  set(projectId, { ...cur, notes: [...cur.notes, note].sort((a, b) => a.time_seconds - b.time_seconds) });
  return note;
}

export async function updateNotes(projectId: string, ids: string[], fields: Partial<Note>) {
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
    supabase.from('notes').delete().eq('id', id);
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
