/**
 * Save to the phone's Photos app (iOS Photos / Android Gallery), with real progress.
 * Works in Expo Go: expo-media-library + expo-file-system are part of Expo Go.
 *
 *  • Asks for "add photos" access only on the first save (write-only), never on app start.
 *  • Saves into a "Duoreels" album when the phone already lets us read albums;
 *    otherwise (write-only / limited access / Android Expo Go) it just saves to Photos.
 *  • The temp copy in the cache is deleted after saving.
 *  • Errors come back as a SaveError with a plain-words message (saveErrorText).
 */
import { Asset } from 'expo-asset';
import * as FileSystem from 'expo-file-system/legacy';
import * as MediaLibrary from 'expo-media-library/legacy';
import { Platform } from 'react-native';

import type { Version } from '@/lib/review';
import { SAMPLE_IMAGES } from '@/lib/sample-images';
import { sampleVideoKey, SAMPLE_VIDEOS } from '@/lib/sample-videos';
import { signedUrl } from '@/lib/storage';

const ALBUM = 'Duoreels';

/* ---------- errors in plain words ---------- */

export type SaveErrorCode = 'permission' | 'connection' | 'storage' | 'missing' | 'web';

export class SaveError extends Error {
  code: SaveErrorCode;
  constructor(code: SaveErrorCode) {
    super(code);
    this.code = code;
  }
}

export function saveErrorCode(e: unknown): SaveErrorCode {
  if (e instanceof SaveError) return e.code;
  const m = String((e as Error)?.message ?? e).toLowerCase();
  if (/space|storage|enospc|disk|full|quota/.test(m)) return 'storage';
  if (/permission|denied|not authorized|unauthorized/.test(m)) return 'permission';
  if (/not ?found|404|no such file|does not exist|missing/.test(m)) return 'missing';
  return 'connection';
}

export function saveErrorText(code: SaveErrorCode) {
  switch (code) {
    case 'permission':
      return 'Duoreels can’t add to Photos yet · allow it in Settings';
    case 'storage':
      return 'Not enough space on your phone · free some up and try again';
    case 'missing':
      return 'That file isn’t there any more';
    case 'web':
      return 'Saving to Photos works on the phone';
    default:
      return 'No connection · try again when you’re online';
  }
}

/* ---------- shared steps ---------- */

export function fileName(projectName: string, v: number, ext = 'mp4') {
  return `${projectName.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '')}_v${v}.${ext}`;
}

/** Write-only access, asked the first time something is saved. */
async function ensurePermission() {
  if (Platform.OS === 'web') throw new SaveError('web');
  try {
    const now = await MediaLibrary.getPermissionsAsync(true);
    if (now.granted) return;
    const asked = await MediaLibrary.requestPermissionsAsync(true);
    if (!asked.granted) throw new SaveError('permission');
  } catch (e) {
    if (e instanceof SaveError) throw e;
    // Some Expo Go builds can't ask at all (Android limits): try to save anyway.
  }
}

/**
 * Put a local file into Photos, in the "Duoreels" album when that's allowed.
 * Returns the Photos id when we have full access (Instagram can open it directly), else null.
 */
async function putInPhotos(localUri: string): Promise<string | null> {
  let full = false;
  try {
    full = (await MediaLibrary.getPermissionsAsync(false)).granted; // never asks
  } catch {}
  if (full) {
    let asset: MediaLibrary.Asset | null = null;
    try {
      asset = await MediaLibrary.createAssetAsync(localUri);
    } catch {}
    if (asset) {
      try {
        const album = await MediaLibrary.getAlbumAsync(ALBUM);
        if (album) await MediaLibrary.addAssetsToAlbumAsync([asset], album, false);
        else await MediaLibrary.createAlbumAsync(ALBUM, asset, false);
      } catch {
        // Album not allowed here: it's already in Photos, that's enough.
      }
      return asset.id;
    }
  }
  try {
    await MediaLibrary.saveToLibraryAsync(localUri);
    return null;
  } catch (e) {
    const code = saveErrorCode(e);
    throw new SaveError(code === 'connection' ? 'permission' : code);
  }
}

/** Save one local picture to Photos (asks for "add photos" access only now, the first time). */
export async function savePictureToPhotos(localUri: string) {
  await ensurePermission();
  await putInPhotos(localUri);
}

async function removeTemp(uri: string | null) {
  if (uri) await FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => {});
}

/** Bundled file (demo video or sample photo) → a named copy in the cache. */
async function bundledCopy(mod: number, name: string) {
  const asset = Asset.fromModule(mod);
  await asset.downloadAsync();
  if (!asset.localUri) throw new SaveError('missing');
  const target = `${FileSystem.cacheDirectory}${name}`;
  await FileSystem.deleteAsync(target, { idempotent: true }).catch(() => {});
  await FileSystem.copyAsync({ from: asset.localUri, to: target });
  return target;
}

async function checkSpace() {
  try {
    const free = await FileSystem.getFreeDiskStorageAsync();
    if (free > 0 && free < 30 * 1024 * 1024) throw new SaveError('storage');
  } catch (e) {
    if (e instanceof SaveError) throw e;
  }
}

/* ---------- one version ---------- */

export type DownloadTask = { done: Promise<'saved' | 'cancelled'>; cancel: () => void };

/** What the saved file will be: a demo MP4, a sample photo, or the real upload. */
export function versionFile(version: Pick<Version, 'video_path' | 'thumb_path' | 'media_kind' | 'number'>, projectName: string) {
  const p = version.video_path;
  const key = p.startsWith('sample-video:') ? p.slice(13) : p.startsWith('sample:') ? sampleVideoKey(projectName) : null;
  if (key !== null) {
    const video = SAMPLE_VIDEOS[key];
    if (video) return { kind: 'bundled' as const, mod: video, ext: 'mp4' };
    // No demo video yet: the sample photo.
    const img = p.startsWith('sample:') ? p.slice(7) : version.thumb_path?.startsWith('sample:') ? version.thumb_path.slice(7) : null;
    const photo = img ? SAMPLE_IMAGES[img as keyof typeof SAMPLE_IMAGES] : null;
    return photo ? { kind: 'bundled' as const, mod: photo as number, ext: 'jpg' } : { kind: 'none' as const, ext: 'mp4' };
  }
  const ext = /^https?:\/\//i.test(p) ? 'mp4' : (p.split('.').pop() ?? 'mp4').toLowerCase();
  return { kind: 'storage' as const, ext: version.media_kind === 'image' && ext === 'mp4' ? 'jpg' : ext };
}

export function downloadVersion(version: Version, projectName: string, onProgress: (pct: number) => void, onAsset?: (photosId: string | null) => void): DownloadTask {
  let cancelled = false;
  let resumable: FileSystem.DownloadResumable | null = null;

  const done = (async () => {
    await ensurePermission();
    await checkSpace();
    const file = versionFile(version, projectName);
    const name = fileName(projectName, version.number, file.ext);
    let local: string | null = null;
    try {
      if (file.kind === 'none') throw new SaveError('missing');
      if (file.kind === 'bundled') {
        onProgress(10);
        local = await bundledCopy(file.mod, name);
        for (let p = 30; p <= 90 && !cancelled; p += 20) {
          onProgress(p);
          await new Promise((r) => setTimeout(r, 80));
        }
      } else {
        const url = /^https?:\/\//i.test(version.video_path) ? version.video_path : await signedUrl(version.video_path);
        if (!url) throw new SaveError('missing');
        const target = `${FileSystem.cacheDirectory}${name}`;
        local = target; // removed in finally, even if cancelled half-way
        resumable = FileSystem.createDownloadResumable(url, target, {}, (p) => {
          if (p.totalBytesExpectedToWrite > 0) onProgress(Math.min(99, Math.round((p.totalBytesWritten / p.totalBytesExpectedToWrite) * 100)));
        });
        let res: FileSystem.FileSystemDownloadResult | undefined;
        try {
          res = await resumable.downloadAsync();
        } catch (e) {
          if (cancelled) return 'cancelled' as const;
          throw new SaveError(saveErrorCode(e));
        }
        if (!res) return 'cancelled' as const;
        if (res.status === 404 || res.status === 400) throw new SaveError('missing');
        if (res.status >= 300) throw new SaveError('connection');
      }
      if (cancelled) return 'cancelled' as const;
      onAsset?.(await putInPhotos(local));
      onProgress(100);
      return 'saved' as const;
    } finally {
      await removeTemp(local);
    }
  })();

  return {
    done,
    cancel: () => {
      cancelled = true;
      resumable?.cancelAsync().catch(() => {});
    },
  };
}

/* ---------- any file in "project-files" (e.g. a footage clip) ---------- */

export async function saveFileToPhotos(path: string, name: string) {
  await ensurePermission();
  await checkSpace();
  const url = /^https?:\/\//i.test(path) ? path : await signedUrl(path);
  if (!url) throw new SaveError('missing');
  const safe = name.replace(/[^A-Za-z0-9._-]+/g, '_');
  const withExt = /\.[a-z0-9]{2,4}$/i.test(safe) ? safe : `${safe}.${(path.split('.').pop() ?? 'mov').toLowerCase()}`;
  const target = `${FileSystem.cacheDirectory}${withExt}`;
  try {
    let res: FileSystem.FileSystemDownloadResult;
    try {
      res = await FileSystem.downloadAsync(url, target);
    } catch (e) {
      throw new SaveError(saveErrorCode(e));
    }
    if (res.status === 404 || res.status === 400) throw new SaveError('missing');
    if (res.status >= 300) throw new SaveError('connection');
    await putInPhotos(res.uri);
  } finally {
    await removeTemp(target);
  }
}
