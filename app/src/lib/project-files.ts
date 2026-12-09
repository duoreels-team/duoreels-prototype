/**
 * A project's files (footage clips and brief references), shared by every screen
 * that shows them: project details, the editor's Footage / Brief, the join page and
 * the Brief page. One small store per project so they all stay in sync, including
 * uploads that are still going (shown with the striped bar).
 */
import { Directory, File, Paths } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import * as VideoThumbnails from 'expo-video-thumbnails';
import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { Platform } from 'react-native';

import { humanError, isNetworkError } from '@/lib/errors';
import { logActivity } from '@/lib/flow';
import { isOffline } from '@/lib/net';
import { enqueue, newId, removeQueued, retryQueued, useQueue, type FileItem } from '@/lib/offline-queue';
import { onUserChange } from '@/lib/reset-caches';
import { MAX_UPLOAD_BYTES, removeFiles, safeFileName, tooBigLine, uploadWithProgress, UploadError, type UploadTask } from '@/lib/storage';
import { supabase } from '@/lib/supabase';

export type FileKind = 'clip' | 'reference';

export type FileRow = {
  id: string;
  kind: FileKind;
  title: string | null;
  file_path: string | null;
  link_url: string | null;
  thumb_path: string | null;
  duration_seconds: number | null;
  size_bytes: number | null;
  mime_type: string | null;
  added_by: string | null;
  created_at: string;
};

/** A file on its way up. 'waiting': made offline, in the outbox; 'failed': the outbox was refused. */
export type Upload = { key: string; kind: FileKind; name: string; thumb: string | null; percent: number; state: 'up' | 'error' | 'waiting' | 'failed'; meta: string; task?: UploadTask };

type Files = { status: 'loading' | 'ready' | 'error'; rows: FileRow[]; ups: Upload[] };

const EMPTY: Files = { status: 'loading', rows: [], ups: [] };
const store = new Map<string, Files>();
onUserChange(() => store.clear());
const listeners = new Set<() => void>();

function get(pid: string) {
  return store.get(pid) ?? EMPTY;
}
function set(pid: string, next: Partial<Files>) {
  store.set(pid, { ...get(pid), ...next });
  listeners.forEach((l) => l());
}
function patchUp(pid: string, key: string, fields: Partial<Upload>) {
  set(pid, { ups: get(pid).ups.map((u) => (u.key === key ? { ...u, ...fields } : u)) });
}

const COLS = 'id, kind, title, file_path, link_url, thumb_path, duration_seconds, size_bytes, mime_type, added_by, created_at';

export async function loadFiles(pid: string) {
  const { data, error } = await supabase.from('footage').select(COLS).eq('project_id', pid).order('created_at');
  if (error) {
    set(pid, { status: get(pid).rows.length ? 'ready' : 'error' });
    return;
  }
  set(pid, { status: 'ready', rows: (data as FileRow[]) ?? [] });
}

export function useProjectFiles(pid: string) {
  const snap = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => get(pid),
  );
  const queue = useQueue();
  useEffect(() => {
    loadFiles(pid);
  }, [pid]);
  // Files made offline show with "Waiting to send" until the outbox sends them.
  return useMemo(() => {
    const waiting: Upload[] = queue
      .filter((q): q is FileItem => q.kind === 'file' && q.projectId === pid && !snap.rows.some((r) => r.id === q.id))
      .map((q) => ({
        key: q.id,
        kind: q.fileKind,
        name: q.name,
        thumb: q.isVideo ? null : q.uri,
        percent: 0,
        state: q.failed ? 'failed' : 'waiting',
        meta: [sizeLabel(q.size), 'from phone'].filter(Boolean).join(' · '),
      }));
    return waiting.length ? { ...snap, ups: [...snap.ups, ...waiting] } : snap;
  }, [snap, queue, pid]);
}

/* ---------- labels ---------- */

export function sizeLabel(bytes: number | null | undefined) {
  if (!bytes) return null;
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1)} GB`;
  if (bytes >= 1e6) return `${Math.max(1, Math.round(bytes / 1e6))} MB`;
  return `${Math.max(1, Math.round(bytes / 1e3))} KB`;
}

export function linkSource(url: string) {
  if (/drive\.google|docs\.google/i.test(url)) return 'Google Drive';
  if (/dropbox/i.test(url)) return 'Dropbox';
  if (/icloud/i.test(url)) return 'iCloud';
  if (/wetransfer|we\.tl/i.test(url)) return 'WeTransfer';
  if (/instagram/i.test(url)) return 'Instagram';
  if (/tiktok/i.test(url)) return 'TikTok';
  if (/youtu/i.test(url)) return 'YouTube';
  if (/xiaohongshu|xhslink/i.test(url)) return 'Xiaohongshu';
  if (/douyin/i.test(url)) return 'Douyin';
  if (/bilibili|b23\.tv/i.test(url)) return 'Bilibili';
  if (/pinterest|pin\.it/i.test(url)) return 'Pinterest';
  if (/(^|\.|\/)x\.com|twitter/i.test(url)) return 'X';
  if (/vimeo/i.test(url)) return 'Vimeo';
  if (/facebook|fb\.watch/i.test(url)) return 'Facebook';
  if (/threads\.net/i.test(url)) return 'Threads';
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return 'Link';
  }
}

export function isVideoRow(r: Pick<FileRow, 'mime_type' | 'duration_seconds'>) {
  return (r.mime_type ?? '').startsWith('video/') || (!r.mime_type && !!r.duration_seconds);
}

/* ---------- add ---------- */

export { MAX_UPLOAD_BYTES };
/**
 * Every video picked from Photos is re-encoded on the phone to H.264, 960×540 (540×960 for a
 * vertical clip), about 25–30 MB a minute: sharp enough to review on a phone, and 1–2 minute
 * clips stay under the Free plan's 50 MB per file. On the Pro plan (bigger files allowed),
 * change this to H264_1280x720 or H264_1920x1080. (iOS only; Android ignores it.)
 */
export const SMALLER_VIDEO = ImagePicker.VideoExportPreset.H264_960x540;

let seq = 0;
const newKey = () => `up${Date.now()}${seq++}`;

/** "+ Add footage" / "+ Add reference" → Photos (several at once). Returns how many were picked. */
export async function addFromLibrary(pid: string, kind: FileKind, me: { id?: string; name: string }) {
  const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['videos', 'images'], allowsMultipleSelection: true, quality: 1, videoExportPreset: SMALLER_VIDEO });
  if (result.canceled) return 0;
  const jobs = result.assets.map((asset) => {
    const id = newId();
    const isVideo = asset.type === 'video';
    const name = asset.fileName ?? `${isVideo ? 'VIDEO' : 'IMG'}_${id.slice(0, 6)}.${isVideo ? 'MOV' : 'JPG'}`;
    const meta = [sizeLabel(asset.fileSize), 'from phone'].filter(Boolean).join(' · ');
    const f: FileJob = {
      id,
      projectId: pid,
      fileKind: kind,
      name,
      uri: asset.uri,
      mimeType: asset.mimeType ?? (isVideo ? 'video/quicktime' : 'image/jpeg'),
      size: asset.fileSize ?? null,
      duration: asset.duration ? asset.duration / 1000 : null,
      isVideo,
      byName: me.name,
    };
    // Checked before anything goes up: over 50 MB never starts.
    if (f.size && f.size > MAX_UPLOAD_BYTES) {
      set(pid, { ups: [...get(pid).ups, { key: id, kind, name, thumb: isVideo ? null : asset.uri, percent: 0, state: 'error', meta: tooBigLine(f.size) }] });
      return Promise.resolve(false);
    }
    // Offline: straight into the outbox.
    if (isOffline() && me.id) {
      queueFile(f, me.id);
      return Promise.resolve(false);
    }
    set(pid, { ups: [...get(pid).ups, { key: id, kind, name, thumb: isVideo ? null : asset.uri, percent: 0, state: 'up', meta }] });
    return uploadOne(f, me.id);
  });
  // Uploads keep going in the background; Activity gets one line when they're up.
  Promise.all(jobs).then((ok) => {
    const done = ok.filter(Boolean).length;
    if (done && kind === 'clip') logActivity({ project_id: pid, by_key: 'M', title: `New footage from ${me.name}`, body: `${done} clip${done === 1 ? '' : 's'} added`, unread: false });
  });
  return result.assets.length;
}

type FileJob = Omit<FileItem, 'kind' | 'uid' | 'created_at' | 'failed'>;

/**
 * Upload the file and save its row; returns the row. Safe to repeat: the storage path and the
 * row id both come from the job's id, so a second try finds them instead of making copies.
 */
async function putFile(f: FileJob, uid: string | undefined, hooks: { onProgress?: (p: number) => void; onTask?: (t: UploadTask) => void; onThumb?: (uri: string) => void } = {}) {
  let thumbUri: string | null = f.isVideo ? null : f.uri;
  if (f.isVideo) {
    try {
      thumbUri = (await VideoThumbnails.getThumbnailAsync(f.uri, { time: 0, quality: 0.6 })).uri;
      hooks.onThumb?.(thumbUri);
    } catch {
      thumbUri = null;
    }
  }
  const folder = f.fileKind === 'clip' ? 'footage' : 'references';
  const path = `${f.projectId}/${folder}/${f.id}-${safeFileName(f.name)}`;
  const task = uploadWithProgress({ path, uri: f.uri, name: f.name, mimeType: f.mimeType, onProgress: hooks.onProgress });
  hooks.onTask?.(task);
  await task.done.catch((e) => {
    // Already up from an earlier try.
    if (e instanceof UploadError && /already exists|duplicate|409/i.test(e.message)) return path;
    throw e;
  });
  let thumbPath: string | null = f.isVideo ? null : path;
  if (f.isVideo && thumbUri) {
    thumbPath = `${f.projectId}/thumbs/${f.id}.jpg`;
    await uploadWithProgress({ path: thumbPath, uri: thumbUri, name: 'thumb.jpg', mimeType: 'image/jpeg' }).done.catch((e) => {
      if (!(e instanceof UploadError && /already exists|duplicate|409/i.test(e.message))) thumbPath = null;
    });
  }
  let { data, error } = await supabase
    .from('footage')
    .insert({
      id: f.id,
      project_id: f.projectId,
      kind: f.fileKind,
      title: f.name,
      file_path: path,
      size_bytes: f.size,
      duration_seconds: f.duration,
      mime_type: f.mimeType,
      thumb_path: thumbPath,
      added_by: uid,
    })
    .select(COLS)
    .single();
  if (error?.code === '23505') ({ data, error } = await supabase.from('footage').select(COLS).eq('id', f.id).single());
  if (error) throw error;
  return data as FileRow;
}

async function uploadOne(f: FileJob, uid?: string) {
  const pid = f.projectId;
  const key = f.id;
  try {
    const row = await putFile(f, uid, {
      onProgress: (percent) => patchUp(pid, key, { percent }),
      onTask: (task) => patchUp(pid, key, { task }),
      onThumb: (thumb) => patchUp(pid, key, { thumb }),
    });
    set(pid, { rows: [...get(pid).rows.filter((r) => r.id !== row.id), row], ups: get(pid).ups.filter((u) => u.key !== key) });
    return true;
  } catch (e) {
    if (e instanceof UploadError && e.message === 'Cancelled') return false;
    console.warn('[upload] failed', f.name, f.size, e instanceof Error ? e.message : e);
    // The connection dropped: keep it in the outbox, it goes up when you're back.
    if (uid && (isOffline() || isNetworkError(e))) {
      set(pid, { ups: get(pid).ups.filter((u) => u.key !== key) });
      queueFile(f, uid);
      return false;
    }
    const tooBig = e instanceof UploadError && e.tooBig;
    patchUp(pid, key, { state: 'error', task: undefined, meta: tooBig ? e.message : 'Couldn’t upload · try again' });
    return false;
  }
}

/** Copy the file into the app's own folder (Photos' temporary copy can vanish), then queue it. */
function queueFile(f: FileJob, uid: string) {
  let uri = f.uri;
  if (Platform.OS !== 'web') {
    try {
      const dir = new Directory(Paths.document, 'outbox');
      if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
      const dest = new File(dir, `${f.id}-${safeFileName(f.name)}`);
      if (!dest.exists) new File(f.uri).copy(dest);
      uri = dest.uri;
    } catch (e) {
      console.warn('[outbox] keep file failed', e);
    }
  }
  enqueue({ ...f, uri, kind: 'file', uid, created_at: new Date().toISOString() });
}

/** The outbox sender for files (lib/offline-senders). */
export async function sendQueuedFile(item: FileItem): Promise<'done' | 'retry' | 'failed'> {
  try {
    const row = await putFile(item, item.uid);
    if (store.has(item.projectId)) set(item.projectId, { rows: [...get(item.projectId).rows.filter((r) => r.id !== row.id), row] });
    forgetLocalCopy(item.uri);
    if (item.fileKind === 'clip') logActivity({ project_id: item.projectId, by_key: 'M', title: `New footage from ${item.byName}`, body: '1 clip added', unread: false });
    return 'done';
  } catch (e) {
    if (isOffline() || isNetworkError(e)) return 'retry';
    console.warn('[outbox] file refused', e instanceof Error ? e.message : e);
    return 'failed';
  }
}

function forgetLocalCopy(uri: string) {
  if (Platform.OS === 'web' || !uri.includes('/outbox/')) return;
  try {
    new File(uri).delete();
  } catch {
    // already gone
  }
}

/** "Paste a link". Returns an error line, or null when it's saved. */
export async function addLink(pid: string, kind: FileKind, url: string, me: { id?: string; name: string }) {
  const src = linkSource(url);
  const key = newKey();
  set(pid, { ups: [...get(pid).ups, { key, kind, name: kind === 'clip' ? `${src} folder` : src, thumb: null, percent: 40, state: 'up', meta: `from ${src}` }] });
  const { data, error } = await supabase
    .from('footage')
    .insert({ project_id: pid, kind, title: kind === 'clip' ? `${src} folder` : src, link_url: url, added_by: me.id })
    .select(COLS)
    .single();
  if (error) {
    const line = humanError(error, 'Couldn’t save the link · try again');
    patchUp(pid, key, { state: 'error', meta: line });
    return line;
  }
  set(pid, { rows: [...get(pid).rows, data as FileRow], ups: get(pid).ups.filter((u) => u.key !== key) });
  if (kind === 'clip') await logActivity({ project_id: pid, by_key: 'M', title: `New footage from ${me.name}`, body: `${src} link added`, unread: false });
  return null;
}

/** Cancel or clear an upload that's still in the list (also one waiting in the outbox). */
export function dropUpload(pid: string, key: string) {
  removeQueued(key);
  get(pid).ups.find((u) => u.key === key)?.task?.cancel();
  set(pid, { ups: get(pid).ups.filter((u) => u.key !== key) });
}

/** Try a refused outbox upload again. */
export const retryUpload = (key: string) => retryQueued(key);

/* ---------- remove (swipe left) ---------- */

/** Removes the row and its files. Returns an error line, or null. */
export async function removeFile(pid: string, row: FileRow) {
  const before = get(pid).rows;
  set(pid, { rows: before.filter((r) => r.id !== row.id) });
  // RLS quietly skips rows you didn't add, so check something was really removed.
  const { data, error } = await supabase.from('footage').delete().eq('id', row.id).select('id');
  if (error || !data?.length) {
    set(pid, { rows: before });
    return "Couldn't remove it · only the person who added it can";
  }
  await removeFiles([row.file_path, row.thumb_path !== row.file_path ? row.thumb_path : null]);
  return null;
}
