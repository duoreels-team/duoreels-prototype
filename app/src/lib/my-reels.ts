/**
 * "Add reel" on your editor page: pick a video (or picture) from Photos, take its first
 * frame as the cover, put the cover in your own folder of the public "avatars" bucket
 * (avatars/<you>/reels/…), and return it for editor_pages.reels. Only the cover is kept,
 * like the prototype's reel tiles.
 */
import * as ImagePicker from 'expo-image-picker';
import * as VideoThumbnails from 'expo-video-thumbnails';

import type { Reel } from '@/lib/ed-state';
import { supabase } from '@/lib/supabase';

const mmss = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** null = cancelled. Throws with a short line to show if something fails. */
export async function pickReel(userId: string): Promise<Reel | null> {
  const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['videos', 'images'], quality: 0.8 });
  if (r.canceled || !r.assets[0]) return null;
  const a = r.assets[0];
  let cover = a.uri;
  if (a.type === 'video') {
    try {
      cover = (await VideoThumbnails.getThumbnailAsync(a.uri, { time: 500, quality: 0.7 })).uri;
    } catch {
      throw new Error('Couldn’t read that video · try another');
    }
  }
  const path = `${userId}/reels/${Date.now()}.jpg`;
  const body = await (await fetch(cover)).arrayBuffer();
  const up = await supabase.storage.from('avatars').upload(path, body, { contentType: 'image/jpeg' });
  if (up.error) throw new Error('Couldn’t add the reel · try again');
  return { img: supabase.storage.from('avatars').getPublicUrl(path).data.publicUrl, dur: a.type === 'video' && a.duration ? mmss(a.duration) : undefined };
}

/** The cover's file in "avatars", if it is one of yours (not a sample). */
export async function removeReelCover(reel: Reel) {
  const m = reel.img.match(/\/avatars\/(.+)$/);
  if (m) await supabase.storage.from('avatars').remove([decodeURIComponent(m[1])]);
}
