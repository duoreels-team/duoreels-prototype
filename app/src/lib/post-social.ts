/**
 * Post to social: SEND hands the final to TikTok / Instagram Reels / YouTube Shorts.
 *
 * None of the three lets another app fill in the title and caption, so:
 *  1. the final is saved to Photos (same as Download),
 *  2. the title, caption and hashtags go to the clipboard ("Copied · just paste"),
 *  3. the first app opens — Instagram straight on this video when Photos gives us its id.
 * More than one app picked: each time you come back to Duoreels, a toast offers the next.
 * An app that isn't on the phone gets a toast instead of nothing happening.
 */
import * as Clipboard from 'expo-clipboard';
import * as Linking from 'expo-linking';
import { AppState, Platform } from 'react-native';

import { downloadVersion, SaveError, saveErrorText } from '@/lib/download';
import type { Version } from '@/lib/review';

type Toast = (text: string, undo?: () => void, icon?: boolean, ms?: number, label?: string) => void;

/** Ways in to each app, tried in order (first one the phone can open wins). */
function urlsFor(app: string, photosId: string | null) {
  switch (app) {
    case 'TikTok':
      return ['snssdk1233://', 'tiktok://'];
    case 'Reels':
      return [...(photosId ? [`instagram://library?LocalIdentifier=${encodeURIComponent(photosId)}`] : []), 'instagram://camera', 'instagram://app'];
    case 'Shorts':
      return ['youtube://'];
    case 'RED':
      return ['xhsdiscover://post', 'xhsdiscover://'];
    default:
      return [];
  }
}

const NAMES: Record<string, string> = { TikTok: 'TikTok', Reels: 'Instagram', Shorts: 'YouTube', RED: '小红书' };

/** Open one app. False when it isn't on this phone. */
async function openApp(app: string, photosId: string | null) {
  for (const url of urlsFor(app, photosId)) {
    try {
      if (await Linking.canOpenURL(url)) {
        await Linking.openURL(url);
        return true;
      }
    } catch {}
  }
  // A scheme this build doesn't list (LSApplicationQueriesSchemes) can still open: just try.
  for (const url of urlsFor(app, photosId)) {
    try {
      await Linking.openURL(url);
      return true;
    } catch {}
  }
  return false;
}

let waiting: { apps: string[]; photosId: string | null; toast: Toast } | null = null;
let watching = false;

/** Back in Duoreels with apps still to go: offer the next one. */
function watchReturn() {
  if (watching) return;
  watching = true;
  AppState.addEventListener('change', (s) => {
    if (s !== 'active' || !waiting || !waiting.apps.length) return;
    const { apps, toast } = waiting;
    const next = apps[0];
    // Let the screen settle after coming back, then offer the next app.
    setTimeout(() => {
      toast(`Next · ${NAMES[next]} · caption still copied`, () => openNext(), true, 8000, `Open ${next}`);
    }, 500);
  });
}

async function openNext() {
  if (!waiting || !waiting.apps.length) return;
  const { apps, photosId, toast } = waiting;
  const [app, ...rest] = apps;
  waiting = { ...waiting, apps: rest };
  if (!(await openApp(app, photosId))) {
    toast(`${NAMES[app]} isn’t on this phone · the video is in Photos`, undefined, false, 4000);
  }
  if (!rest.length) waiting = null;
}

/**
 * SEND. Returns an error line to show, or null when it went (the caller shows nothing more).
 */
export async function sendToApps(opts: { apps: string[]; version: Version | null; projectName: string; text: string; toast: Toast }): Promise<string | null> {
  const { apps, version, projectName, text, toast } = opts;
  if (!apps.length) return null;
  if (Platform.OS === 'web') return 'Posting works in the phone app';
  if (!version || version.media_kind === 'image') return 'No final video yet · ask your editor for one';

  // 1. The final into Photos.
  let photosId: string | null = null;
  try {
    const res = await downloadVersion(version, projectName, () => {}, (id) => (photosId = id)).done;
    if (res !== 'saved') return null;
  } catch (e) {
    return saveErrorText(e instanceof SaveError ? e.code : 'connection');
  }

  // 2. Words to the clipboard.
  if (text.trim()) await Clipboard.setStringAsync(text.trim()).catch(() => {});

  // 3. First app now, the rest when you come back.
  waiting = { apps: [...apps], photosId, toast };
  watchReturn();
  toast(text.trim() ? 'Copied · just paste' : 'Video saved to Photos', undefined, true, 2000);
  await new Promise((r) => setTimeout(r, 700));
  await openNext();
  return null;
}
