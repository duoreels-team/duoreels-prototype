/**
 * Notifications on this phone (Part 5, 025_push_notifications.sql + send-push).
 *
 *  • Real push: once you say yes, this phone's Expo push token is saved in public.push_tokens
 *    (save_push_token), and the server (database triggers → send-push) pings you about new
 *    versions, notes, messages, invites and payments, even when the app is closed.
 *    Needs a development build or TestFlight: Expo Go can't get a push token (no EAS
 *    projectId yet, and Android Expo Go has no remote push since SDK 53).
 *  • Local, for Expo Go today: while the app is in the background but still listening
 *    (Realtime), the same events show as a local notification. Skipped when this phone has a
 *    real push token, so nothing arrives twice.
 *  • In the app (active), the existing toasts are enough: the handler below hides banners for
 *    the kinds that already toast.
 */
import Constants, { ExecutionEnvironment } from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { AndroidImportance, IosAuthorizationStatus } from 'expo-notifications';
import { Platform } from 'react-native';

import { onUserChange } from '@/lib/reset-caches';
import { supabase, type Profile } from '@/lib/supabase';

/** What a notification is about. Must match send-push and 025's triggers. */
export type PushCategory = 'versions' | 'notes' | 'more_time' | 'messages' | 'payments' | 'invites' | 'nudge' | 'test';

/** The data every notification carries: where a tap goes, and in which view. */
export type PushData = { url?: string; as?: 'creator' | 'editor' | null; category?: PushCategory };

/** Profile switch for each kind (profiles.notify_*). Test always comes through. */
const PREF: Record<Exclude<PushCategory, 'test'>, keyof Profile> = {
  versions: 'notify_versions',
  notes: 'notify_replies',
  more_time: 'notify_more_time',
  messages: 'notify_messages',
  payments: 'notify_payments',
  invites: 'notify_invites',
  nudge: 'notify_versions',
};

/** Kinds the app already shows as a toast while you're in it ("Emily uploaded v2"). */
const TOASTED = new Set<PushCategory>(['versions', 'notes', 'more_time']);

export const isWeb = Platform.OS === 'web';
export const inExpoGo = Constants.executionEnvironment === ExecutionEnvironment.StoreClient;

/** The EAS project id (from `npx eas-cli@latest init`), or null before that. */
export function easProjectId(): string | null {
  const id = (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas?.projectId ?? Constants.easConfig?.projectId;
  return id || null;
}

/** Real push can work here: a native build (not Expo Go, not web) that knows its EAS project. */
export const remotePushPossible = () => !isWeb && !inExpoGo && !!easProjectId();

/* ---------- once, at start-up ---------- */

let handlerSet = false;
/** Foreground: no banner for what already toasts; everything else (messages, invites, test) shows. */
export function setUpNotificationHandler() {
  if (handlerSet || isWeb) return;
  handlerSet = true;
  Notifications.setNotificationHandler({
    handleNotification: async (n) => {
      const cat = (n.request.content.data as PushData | undefined)?.category;
      const show = !(cat && TOASTED.has(cat));
      return { shouldShowBanner: show, shouldShowList: show, shouldPlaySound: show, shouldSetBadge: false };
    },
  });
  // Android 8+: notifications need a channel; Android 13+ only asks for permission once one exists.
  if (Platform.OS === 'android') {
    Notifications.setNotificationChannelAsync('default', {
      name: 'Duoreels',
      importance: AndroidImportance.HIGH,
      lightColor: '#8E6CFF',
      vibrationPattern: [0, 200, 120, 200],
    }).catch(() => {});
  }
}

/* ---------- permission ---------- */

export type PermState = 'granted' | 'undetermined' | 'denied';

export async function permissionState(): Promise<PermState> {
  if (isWeb) return 'denied';
  try {
    const p = await Notifications.getPermissionsAsync();
    if (p.granted || p.ios?.status === IosAuthorizationStatus.PROVISIONAL) return 'granted';
    return p.canAskAgain ? 'undetermined' : 'denied';
  } catch {
    return 'denied';
  }
}

/** The system prompt. Call it after our own "Get a ping…?" sheet, never at launch. */
export async function askPermission(): Promise<boolean> {
  if (isWeb) return false;
  try {
    const p = await Notifications.requestPermissionsAsync();
    return p.granted || p.ios?.status === IosAuthorizationStatus.PROVISIONAL;
  } catch {
    return false;
  }
}

/* ---------- "Not now" on our sheet: don't ask again for a while ---------- */

const SNOOZE_KEY = 'duoreels-push-ask-snooze';
const SNOOZE_DAYS = 14;
const store = () => (globalThis as { localStorage?: Storage }).localStorage;

export function askSnoozed() {
  const until = Number(store()?.getItem(SNOOZE_KEY) ?? 0);
  return until > Date.now();
}
export function snoozeAsk() {
  store()?.setItem(SNOOZE_KEY, String(Date.now() + SNOOZE_DAYS * 86400_000));
}

/* ---------- this phone's push token ---------- */

let myToken: string | null = null;
/** This phone has a real push token saved: the server covers notifications, so no local ones. */
export const hasRemoteToken = () => !!myToken;

onUserChange(() => {
  myToken = null;
});

/**
 * Get the Expo push token and save it (upsert on the token). Quietly does nothing in Expo Go,
 * on the web, without permission, or before `eas init` (no projectId).
 */
export async function registerPushToken(): Promise<string | null> {
  if (!remotePushPossible()) return null;
  if ((await permissionState()) !== 'granted') return null;
  try {
    const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId: easProjectId()! });
    if (!token) return null;
    const { error } = await supabase.rpc('save_push_token', { p_token: token, p_platform: Platform.OS });
    if (error) {
      if (__DEV__) console.warn('[push] save token', error.message);
      return null;
    }
    myToken = token;
    return token;
  } catch (e) {
    // Offline, or Expo's servers didn't answer: try again next start.
    if (__DEV__) console.warn('[push] no token', e);
    return null;
  }
}

/** Signing out: this phone stops getting the account's pushes. */
export async function forgetPushToken() {
  const t = myToken;
  myToken = null;
  if (!t) return;
  try {
    await supabase.from('push_tokens').delete().eq('token', t);
  } catch {}
}

/* ---------- local notifications (Expo Go, app in the background) ---------- */

/** Does this person want this kind? (master switch + the kind's own switch) */
export function wants(profile: Profile | null | undefined, cat: PushCategory) {
  if (cat === 'test') return true;
  if (profile?.notify_on === false) return false;
  return (profile?.[PREF[cat]] as boolean | undefined) ?? true;
}

/** Inside quiet hours, by this phone's clock. */
function quietNow(profile: Profile | null | undefined) {
  if (!profile?.quiet_start || !profile?.quiet_end) return false;
  const mins = (t: string) => {
    const [h, m] = t.split(':').map(Number);
    return h * 60 + (m || 0);
  };
  const d = new Date();
  const now = d.getHours() * 60 + d.getMinutes();
  const s = mins(profile.quiet_start);
  const e = mins(profile.quiet_end);
  if (s === e) return false;
  return s < e ? now >= s && now < e : now >= s || now < e;
}

/** Show it now as a local notification (only for what the person wants). */
export async function notifyLocal(profile: Profile | null | undefined, n: { title: string; body: string; category: PushCategory; url?: string; as?: 'creator' | 'editor' | null }) {
  if (isWeb) return false;
  if (n.category !== 'test' && (!wants(profile, n.category) || quietNow(profile))) return false;
  if ((await permissionState()) !== 'granted') return false;
  try {
    const data: PushData = { url: n.url, as: n.as ?? null, category: n.category };
    await Notifications.scheduleNotificationAsync({
      content: { title: n.title, body: n.body, data, sound: 'default' },
      trigger: null,
    });
    return true;
  } catch {
    return false;
  }
}

/* ---------- "Send me a test notification" ---------- */

/**
 * Goes through the real path (send-push {test:true}). If this account has no push token
 * (Expo Go), falls back to a local notification. Returns the line to toast.
 */
export async function sendTestNotification(profile: Profile | null | undefined): Promise<{ text: string; ok: boolean }> {
  if (isWeb) return { text: 'Notifications work in the phone app', ok: false };
  if ((await permissionState()) !== 'granted' && !(await askPermission())) {
    return { text: 'Allow notifications in Settings first', ok: false };
  }
  if (!myToken) await registerPushToken();
  const { data, error } = await supabase.functions.invoke<{ sent: number; tokens: number }>('send-push', { body: { test: true } });
  if (!error && data && data.sent > 0) return { text: data.sent === 1 ? 'Sent · it should buzz in a moment' : `Sent to ${data.sent} phones`, ok: true };
  const local = await notifyLocal(profile, { title: 'Duoreels', body: 'Test ping · this is how updates will look', category: 'test', url: 'notifications' });
  if (local) return { text: 'Sent as a local notification · real push needs the dev build', ok: true };
  return { text: "Couldn't send a test right now", ok: false };
}
