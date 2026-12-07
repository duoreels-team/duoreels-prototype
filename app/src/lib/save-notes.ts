/**
 * Save notes (prototype exportNotes / exPdf / exImg / exCopy, Dec 2): PDF, images, text.
 * Works in Expo Go: expo-print, expo-sharing, expo-clipboard, expo-video-thumbnails,
 * expo-file-system and expo-media-library all ship with it.
 */
import { Asset } from 'expo-asset';
import * as Clipboard from 'expo-clipboard';
import * as FileSystem from 'expo-file-system/legacy';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import * as VideoThumbnails from 'expo-video-thumbnails';
import { Platform } from 'react-native';

import { versionFile } from '@/lib/download';
import { onUserChange } from '@/lib/reset-caches';
import { fmt, fmtRange, type Note, type Version } from '@/lib/review';
import { SAMPLE_IMAGES } from '@/lib/sample-images';
import { signedUrl } from '@/lib/storage';

/** One note as it is saved: its time, who wrote it, the words, done or not. */
export type SaveNote = { note: Note; who: string; version: Version | null };

/** What a note says, also when it has no words (drawing, voice…). */
export function noteWords(n: Note) {
  if (n.body?.trim()) return n.body.trim();
  if (n.kind === 'draw' || n.drawing_path || n.drawing_svg) return 'Drawing';
  if (n.kind === 'voice' || n.audio_path) return 'Voice note';
  if (n.image_path) return 'Picture';
  if (n.link_url) return n.link_url;
  return 'Pin';
}

/* ---------- frames: the picture at the note's second ---------- */

type Source = { uri: string; video: boolean } | null;
const sources = new Map<string, Promise<Source>>();
onUserChange(() => sources.clear());

async function bundledUri(mod: number) {
  const a = Asset.fromModule(mod);
  await a.downloadAsync();
  return a.localUri ?? a.uri;
}

/** Where a version's video (or picture) can be read from on this phone. */
function sourceOf(v: Version, projectName: string): Promise<Source> {
  const key = `${v.id}:${v.video_path}`;
  let hit = sources.get(key);
  if (!hit) {
    hit = (async () => {
      const f = versionFile(v, projectName);
      const video = ['mp4', 'mov', 'm4v'].includes(f.ext);
      if (f.kind === 'bundled') return { uri: await bundledUri(f.mod), video };
      if (f.kind === 'storage') {
        const url = /^https?:\/\//i.test(v.video_path) ? v.video_path : await signedUrl(v.video_path);
        return url ? { uri: url, video: v.media_kind === 'video' && video } : null;
      }
      return null;
    })().catch((e) => {
      console.warn('[save notes] no source', e);
      return null;
    });
    sources.set(key, hit);
  }
  return hit;
}

/** The version's own poster picture, when there's no frame. */
async function posterOf(v: Version | null) {
  const t = v?.thumb_path;
  if (!t) return null;
  if (t.startsWith('sample:')) {
    const mod = SAMPLE_IMAGES[t.slice(7) as keyof typeof SAMPLE_IMAGES];
    return mod ? bundledUri(mod as number) : null;
  }
  return signedUrl(t);
}

/** A local or https picture of the frame at the note's time. */
export async function frameAt(n: Note, v: Version | null, projectName: string): Promise<string | null> {
  if (v) {
    const src = await sourceOf(v, projectName);
    if (src && !src.video) return src.uri;
    if (src?.video) {
      try {
        const t = await VideoThumbnails.getThumbnailAsync(src.uri, { time: Math.max(0, Math.round(n.time_seconds * 1000)), quality: 0.6 });
        return t.uri;
      } catch (e) {
        console.warn('[save notes] frame failed', n.time_seconds, e);
      }
    }
  }
  return posterOf(v).catch(() => null);
}

/** A local copy of any picture uri (https is downloaded into the cache). */
async function localCopy(uri: string) {
  if (!/^https?:\/\//i.test(uri)) return uri;
  const to = `${FileSystem.cacheDirectory}note-frame-${Date.now()}-${Math.round(Math.random() * 1e6)}.jpg`;
  const r = await FileSystem.downloadAsync(uri, to);
  return r.uri;
}

async function dataUri(uri: string | null) {
  if (!uri) return null;
  try {
    const local = await localCopy(uri);
    const b64 = await FileSystem.readAsStringAsync(local, { encoding: FileSystem.EncodingType.Base64 });
    const type = /\.png(\?|$)/i.test(local) ? 'image/png' : 'image/jpeg';
    return `data:${type};base64,${b64}`;
  } catch (e) {
    console.warn('[save notes] picture failed', e);
    return null;
  }
}

/* ---------- PDF ---------- */

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const safe = (s: string) => s.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'notes';

/** An A4 PDF (prototype exPdf print CSS), then the share sheet: Files, AirDrop, Mail… */
export async function saveNotesPdf(title: string, projectName: string, rows: SaveNote[]) {
  if (Platform.OS === 'web') throw new Error('web');
  const frames = await Promise.all(rows.map((r) => frameAt(r.note, r.version, projectName).then(dataUri)));
  const date = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  const css =
    'body{font:15px -apple-system,Helvetica,Arial;margin:40px;color:#111}h1{font:800 28px -apple-system,Helvetica;margin:0 0 4px}p.m{color:#666;margin:0 0 24px}' +
    '.r{display:flex;gap:16px;padding:14px 0;border-top:1px solid #ddd;break-inside:avoid;page-break-inside:avoid}' +
    '.f{width:90px;height:120px;border-radius:8px;object-fit:cover;flex:none;background:#eee;-webkit-print-color-adjust:exact;print-color-adjust:exact}' +
    '.t{font:600 14px ui-monospace,Menlo,monospace;color:#6b4dff}.d{color:#999;text-decoration:line-through}.w{color:#666;font-size:13px}';
  const body = rows
    .map((r, i) => {
      const n = r.note;
      const f = frames[i] ? `<img class="f" src="${frames[i]}">` : '<div class="f"></div>';
      return `<div class="r">${f}<div><div class="t">${esc(n.end_seconds != null ? fmtRange(n) : fmt(n.time_seconds))}</div>${r.who ? `<div class="w">${esc(r.who)}${n.done ? ' · done' : ''}</div>` : ''}<div class="${n.done ? 'd' : ''}">${esc(noteWords(n))}</div></div></div>`;
    })
    .join('');
  const html = `<html><head><meta charset="utf-8"><title>Notes · ${esc(title)}</title><style>${css}</style></head><body><h1>Notes</h1><p class="m">${esc(title)} · ${rows.length} note${rows.length === 1 ? '' : 's'} · ${esc(date)} · from Duoreels</p>${body}</body></html>`;
  const { uri } = await Print.printToFileAsync({ html, width: 595, height: 842 });
  // A file name people recognise in Files / AirDrop.
  const named = `${FileSystem.cacheDirectory}Notes-${safe(title)}.pdf`;
  await FileSystem.deleteAsync(named, { idempotent: true }).catch(() => {});
  await FileSystem.moveAsync({ from: uri, to: named });
  if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing is not available');
  await Sharing.shareAsync(named, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: `Notes · ${title}` });
}

/* ---------- text ---------- */

/** "<Project> · vN" and one line per note: "0:12  note text". */
export async function copyNotesText(title: string, rows: SaveNote[]) {
  const lines = rows.map((r) => `${fmt(r.note.time_seconds)}  ${noteWords(r.note)}`);
  await Clipboard.setStringAsync([title, ...lines].join('\n'));
}
