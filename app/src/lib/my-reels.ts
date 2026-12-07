/**
 * "Add reel" on your editor page: pick a video (or picture) from Photos. A video is
 * uploaded whole (so creators can watch it) plus its first frame as the cover; both go in
 * your own folder of the public "avatars" bucket (avatars/<you>/reels/…) and are returned
 * for editor_pages.reels.
 */
import * as ImagePicker from 'expo-image-picker';
import * as VideoThumbnails from 'expo-video-thumbnails';
import { Platform } from 'react-native';

import type { Reel } from '@/lib/ed-state';
import { SMALLER_VIDEO } from '@/lib/project-files';
import { uploadWithProgress } from '@/lib/storage';
import { supabase } from '@/lib/supabase';

const mmss = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

const publicUrl = (path: string) => supabase.storage.from('avatars').getPublicUrl(path).data.publicUrl;

/** First frame of a video as a jpeg (the web draws it from a <video> element). */
async function firstFrame(uri: string): Promise<Blob | ArrayBuffer> {
  if (Platform.OS !== 'web') {
    const t = await VideoThumbnails.getThumbnailAsync(uri, { time: 500, quality: 0.7 });
    return (await fetch(t.uri)).arrayBuffer();
  }
  return new Promise((resolve, reject) => {
    const v = document.createElement('video');
    v.muted = true;
    v.playsInline = true;
    v.preload = 'auto';
    v.src = uri;
    v.onloadeddata = () => {
      v.currentTime = Math.min(0.5, (v.duration || 1) / 2);
    };
    v.onseeked = () => {
      const c = document.createElement('canvas');
      c.width = v.videoWidth;
      c.height = v.videoHeight;
      c.getContext('2d')?.drawImage(v, 0, 0);
      c.toBlob((b) => (b ? resolve(b) : reject(new Error('no frame'))), 'image/jpeg', 0.7);
    };
    v.onerror = () => reject(new Error('no frame'));
  });
}

/** null = cancelled. Throws with a short line to show if something fails. */
export async function pickReel(userId: string): Promise<Reel | null> {
  const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['videos', 'images'], quality: 0.8, videoExportPreset: SMALLER_VIDEO, videoMaxDuration: 90 });
  if (r.canceled || !r.assets[0]) return null;
  const a = r.assets[0];
  const ts = Date.now();
  const coverPath = `${userId}/reels/${ts}.jpg`;

  let cover: Blob | ArrayBuffer;
  try {
    cover = a.type === 'video' ? await firstFrame(a.uri) : await (await fetch(a.uri)).arrayBuffer();
  } catch {
    throw new Error('Couldn’t read that video · try another');
  }
  const up = await supabase.storage.from('avatars').upload(coverPath, cover, { contentType: 'image/jpeg' });
  if (up.error) throw new Error('Couldn’t add the reel · try again');
  if (a.type !== 'video') return { img: publicUrl(coverPath) };

  const videoPath = `${userId}/reels/${ts}.mp4`;
  try {
    await uploadWithProgress({ bucket: 'avatars', path: videoPath, uri: a.uri, name: `${ts}.mp4`, mimeType: a.mimeType || 'video/mp4' }).done;
  } catch (e) {
    await supabase.storage.from('avatars').remove([coverPath]);
    const big = e instanceof Error && /too big|large|maximum|MB/i.test(e.message);
    throw new Error(big ? 'That video is too big · try a shorter one' : 'Couldn’t upload the video · try again');
  }
  return { img: publicUrl(coverPath), video: publicUrl(videoPath), dur: a.duration ? mmss(a.duration) : undefined };
}

/** Your reel's files in "avatars" (cover and video), if they're yours (not a sample). */
export async function removeReelCover(reel: Reel) {
  const paths = [reel.img, reel.video]
    .map((u) => u?.match(/\/avatars\/(.+)$/)?.[1])
    .filter((x): x is string => !!x)
    .map(decodeURIComponent);
  if (paths.length) await supabase.storage.from('avatars').remove(paths);
}
