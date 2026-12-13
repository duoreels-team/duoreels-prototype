/**
 * Files in the private "project-files" bucket (always under "<project id>/…").
 */
import { File } from 'expo-file-system';
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';

import { isOffline } from '@/lib/net';
import { supabase } from '@/lib/supabase';
import { onUserChange } from '@/lib/reset-caches';

export const BUCKET = 'project-files';

const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL!;
const SUPABASE_KEY = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;

export type UploadTask = {
  /** Resolves with the stored path once the whole file is up. */
  done: Promise<string>;
  cancel: () => void;
};

export class UploadError extends Error {
  constructor(
    message: string,
    public readonly tooBig = false,
    /** The HTTP status, when the server answered (lib/errors reads it: 402, 413, 429…). */
    public readonly status = 0,
  ) {
    super(message);
  }
}

/** "My Clip (1).MOV" → "My-Clip-1.MOV" */
export function safeFileName(name: string) {
  return name.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/-+/g, '-').slice(-80) || 'file';
}

/** Supabase Free plan: every file is capped at 50 MB (fixed; Pro can raise it). */
export const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;
/** "72 MB" */
export const mbLabel = (bytes: number) => `${Math.max(1, Math.round(bytes / (1024 * 1024)))} MB`;
/** The line shown on a file that's over the limit (checked before it starts going up). */
export const tooBigLine = (_bytes?: number | null) => 'That file is over 50 MB · try a shorter clip';

/** Files bigger than this go up in 6 MB pieces (resumable upload, as Supabase recommends). */
const CHUNK = 6 * 1024 * 1024;

/**
 * Upload a local file (photo library, recording…) with real progress.
 * supabase-js can't report progress, so this talks to the Storage API directly
 * with the signed-in user's token (never a secret key).
 * On the phone, files over 6 MB use Supabase's resumable (TUS) upload: 6 MB pieces, each one
 * retried if the network drops, so a long video doesn't fail halfway or time out.
 */
export function uploadWithProgress(opts: {
  path: string;
  uri: string;
  name: string;
  mimeType: string;
  onProgress?: (percent: number) => void;
  /** Defaults to "project-files"; editor reels go to the public "avatars" bucket. */
  bucket?: string;
}): UploadTask {
  let xhr: XMLHttpRequest | null = null;
  let cancelled = false;

  const done = (async () => {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) throw new UploadError('Not signed in');
    if (isOffline()) throw new UploadError('Network error');
    if (cancelled) throw new UploadError('Cancelled');

    const size = Platform.OS === 'web' ? null : fileSize(opts.uri);
    if (size != null && size > MAX_UPLOAD_BYTES) throw new UploadError(tooBigLine(size), true);
    if (size != null && size > CHUNK) {
      await resumable(opts, size, token, () => cancelled, (x) => (xhr = x));
      return opts.path;
    }
    // On the web a file is a blob: URL; send its bytes (the {uri} form below is React Native only).
    const webBlob = Platform.OS === 'web' ? await (await fetch(opts.uri)).blob() : null;

    return new Promise<string>((resolve, reject) => {
      const x = new XMLHttpRequest();
      xhr = x;
      x.open('POST', `${SUPABASE_URL}/storage/v1/object/${opts.bucket ?? BUCKET}/${opts.path.split('/').map(encodeURIComponent).join('/')}`);
      x.setRequestHeader('Authorization', `Bearer ${token}`);
      x.setRequestHeader('apikey', SUPABASE_KEY);
      x.setRequestHeader('x-upsert', 'false');
      x.upload.onprogress = (e) => {
        if (e.lengthComputable) opts.onProgress?.(Math.min(99, Math.round((e.loaded / e.total) * 100)));
      };
      x.onload = () => {
        if (x.status >= 200 && x.status < 300) {
          opts.onProgress?.(100);
          resolve(opts.path);
        } else {
          const tooBig = x.status === 413 || /maximum allowed size|too large|exceeded/i.test(x.responseText);
          console.warn('[upload] failed', x.status, x.responseText.slice(0, 200));
          reject(new UploadError(tooBig ? tooBigLine(size) : x.responseText || `Upload failed (${x.status})`, tooBig, x.status));
        }
      };
      x.onerror = () => reject(new UploadError('Network error'));
      x.onabort = () => reject(new UploadError('Cancelled'));

      const form = new FormData();
      form.append('cacheControl', '3600');
      // React Native reads the file from its uri; the web sends the blob.
      if (webBlob) form.append('', new Blob([webBlob], { type: opts.mimeType }), opts.name);
      else form.append('', { uri: opts.uri, name: opts.name, type: opts.mimeType } as unknown as Blob);
      x.send(form);
    });
  })();

  return {
    done,
    cancel: () => {
      cancelled = true;
      try {
        xhr?.abort();
      } catch {
        // not started yet
      }
    },
  };
}

function fileSize(uri: string) {
  try {
    const n = new File(uri).size;
    return typeof n === 'number' && n > 0 ? n : null;
  } catch {
    return null;
  }
}

/** TUS metadata values are base64 (our paths and types are plain ASCII). */
const b64 = (v: string) => globalThis.btoa(v);

/** One request with XMLHttpRequest (React Native's fetch can't report upload progress). */
function request(
  method: string,
  url: string,
  headers: Record<string, string>,
  body: Uint8Array | null,
  onSent: ((loaded: number) => void) | null,
  keep: (x: XMLHttpRequest) => void,
) {
  return new Promise<{ status: number; text: string; header: (h: string) => string | null }>((resolve, reject) => {
    const x = new XMLHttpRequest();
    keep(x);
    x.open(method, url);
    for (const [k, v] of Object.entries(headers)) x.setRequestHeader(k, v);
    if (onSent) x.upload.onprogress = (e) => onSent(e.loaded);
    x.onload = () => resolve({ status: x.status, text: x.responseText ?? '', header: (h) => x.getResponseHeader(h) });
    x.onerror = () => reject(new UploadError('Network error'));
    x.onabort = () => reject(new UploadError('Cancelled'));
    x.send(body as unknown as XMLHttpRequestBodyInit);
  });
}

/** Supabase resumable upload (TUS 1.0): create, then send 6 MB pieces; resume after a drop. */
async function resumable(
  opts: { path: string; uri: string; mimeType: string; onProgress?: (percent: number) => void; bucket?: string },
  size: number,
  token: string,
  isCancelled: () => boolean,
  keep: (x: XMLHttpRequest) => void,
) {
  const auth = { Authorization: `Bearer ${token}`, apikey: SUPABASE_KEY, 'Tus-Resumable': '1.0.0' };
  const made = await request(
    'POST',
    `${SUPABASE_URL}/storage/v1/upload/resumable`,
    {
      ...auth,
      'Upload-Length': String(size),
      'x-upsert': 'false',
      'Upload-Metadata': [
        `bucketName ${b64(opts.bucket ?? BUCKET)}`,
        `objectName ${b64(opts.path)}`,
        `contentType ${b64(opts.mimeType)}`,
        `cacheControl ${b64('3600')}`,
      ].join(','),
    },
    null,
    null,
    keep,
  );
  if (made.status === 413 || /maximum|too large|exceeded/i.test(made.text)) throw new UploadError(tooBigLine(size), true);
  const loc = made.header('Location') ?? made.header('location');
  if (made.status !== 201 || !loc) {
    console.warn('[upload] resumable create failed', made.status, made.text.slice(0, 200));
    throw new UploadError(made.text || `Upload failed (${made.status})`, false, made.status);
  }
  const url = /^https?:/i.test(loc) ? loc : `${SUPABASE_URL}${loc.startsWith('/') ? '' : '/'}${loc}`;

  const handle = new File(opts.uri).open();
  try {
    let offset = 0;
    let tries = 0;
    while (offset < size) {
      if (isCancelled()) throw new UploadError('Cancelled');
      handle.offset = offset;
      const piece = await handle.readBytes(Math.min(CHUNK, size - offset));
      try {
        const r = await request(
          'PATCH',
          url,
          { ...auth, 'Upload-Offset': String(offset), 'Content-Type': 'application/offset+octet-stream' },
          piece,
          (loaded) => opts.onProgress?.(Math.min(99, Math.round(((offset + loaded) / size) * 100))),
          keep,
        );
        if (r.status === 413) throw new UploadError(tooBigLine(size), true);
        if (r.status !== 204 && r.status !== 200) throw new UploadError(`Piece failed (${r.status}) ${r.text.slice(0, 200)}`);
        offset = Number(r.header('Upload-Offset') ?? offset + piece.length);
        tries = 0;
      } catch (e) {
        if (e instanceof UploadError && (e.tooBig || e.message === 'Cancelled')) throw e;
        // Offline now: stop here, the outbox sends it again when the phone is back.
        if (isOffline()) throw new UploadError('Network error');
        if (++tries > 3) {
          console.warn('[upload] resumable gave up', e instanceof Error ? e.message : e);
          throw e instanceof UploadError ? e : new UploadError('Network error');
        }
        console.warn('[upload] piece failed, resuming', tries, e instanceof Error ? e.message : e);
        await new Promise((res) => setTimeout(res, 1000 * tries));
        // Ask the server how much it has, then carry on from there.
        try {
          const h = await request('HEAD', url, auth, null, null, keep);
          const at = Number(h.header('Upload-Offset'));
          if (Number.isFinite(at)) offset = at;
        } catch {
          // try the same piece again
        }
      }
    }
    opts.onProgress?.(100);
  } finally {
    try {
      handle.close();
    } catch {
      // already closed
    }
  }
}

export async function removeFiles(paths: (string | null | undefined)[]) {
  const list = paths.filter((p): p is string => !!p);
  if (list.length) await supabase.storage.from(BUCKET).remove(list);
}

/* ---------- show a private file: short-lived signed link, cached ---------- */

// Kept on the phone for a week, so the same link comes back after a restart: the video player
// and the image cache key on the link, and a fresh link would download the whole file again.
const SIGNED_KEY = 'duoreels.signed.v1';
const SIGNED_SECONDS = 7 * 24 * 3600;
const signed = new Map<string, { url: string; until: number }>();
let signedLoaded = false;
function loadSigned() {
  if (signedLoaded) return;
  signedLoaded = true;
  try {
    const raw = globalThis.localStorage?.getItem(SIGNED_KEY);
    if (!raw) return;
    const now = Date.now();
    for (const [k, v] of Object.entries(JSON.parse(raw) as Record<string, { url: string; until: number }>)) if (v.until > now) signed.set(k, v);
  } catch {}
}
let saveTimer: ReturnType<typeof setTimeout> | null = null;
function saveSigned() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    try {
      globalThis.localStorage?.setItem(SIGNED_KEY, JSON.stringify(Object.fromEntries(signed)));
    } catch {}
  }, 500);
}
onUserChange(() => {
  signed.clear();
  try {
    globalThis.localStorage?.removeItem(SIGNED_KEY);
  } catch {}
});

export async function signedUrl(path: string) {
  loadSigned();
  const hit = signed.get(path);
  if (hit && hit.until > Date.now()) return hit.url;
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(path, SIGNED_SECONDS);
  if (error || !data) return null;
  // Used until a day before it runs out.
  signed.set(path, { url: data.signedUrl, until: Date.now() + (SIGNED_SECONDS - 24 * 3600) * 1000 });
  saveSigned();
  return data.signedUrl;
}

/** A video from the web plays from the phone's cache after the first time (saves data and our bandwidth). */
export function cachedVideo<T extends string | number | null | undefined>(src: T) {
  return typeof src === 'string' && /^https?:/.test(src) ? { uri: src, useCaching: true } : src;
}

function cachedUrl(path: string | null | undefined) {
  loadSigned();
  const hit = path ? signed.get(path) : undefined;
  return hit && hit.until > Date.now() ? hit.url : null;
}

export function useSignedUrl(path: string | null | undefined) {
  const [url, setUrl] = useState<string | null>(() => cachedUrl(path));
  useEffect(() => {
    let live = true;
    if (!path) return;
    signedUrl(path).then((u) => {
      if (live) setUrl(u);
    });
    return () => {
      live = false;
    };
  }, [path]);
  return path ? url : null;
}
