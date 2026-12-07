/**
 * Me → "Download my data" and "Delete account" (Apple 5.1.1(v)).
 * Both run on the server (Edge Functions export-my-data and delete-account, 021); this file
 * calls them, saves the export as a JSON file to share, and wipes the phone after a delete.
 * Never throws: every call answers with plain words for the person, or nothing when it worked.
 */
import { FunctionsHttpError } from '@supabase/supabase-js';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';

import { resetUserCaches } from '@/lib/reset-caches';
import { supabase } from '@/lib/supabase';

export const DEMO_CANT_DELETE = "The demo account can't be deleted.";

/** Status + code from a failed Edge Function call (the real error goes to the console). */
async function failure(name: string, error: unknown): Promise<{ status?: number; code?: string }> {
  if (error instanceof FunctionsHttpError) {
    const status = error.context?.status as number | undefined;
    let code: string | undefined;
    try {
      code = ((await error.context.json()) as { code?: string }).code;
    } catch {
      /* not JSON */
    }
    console.warn(`[account] ${name} failed`, status, code ?? '');
    return { status, code };
  }
  console.warn(`[account] ${name} failed`, error instanceof Error ? error.message : error);
  return {};
}

/* ---------- Download my data ---------- */

/** Ask the server for everything, save it as a .json file, open the share sheet. */
export async function downloadMyData(): Promise<string | null> {
  try {
    const { data, error } = await supabase.functions.invoke<Record<string, unknown>>('export-my-data', { body: {} });
    if (error || !data) {
      const f = await failure('export', error ?? 'empty answer');
      if (f.status === 404) return "Download isn't switched on yet. Try again later.";
      if (f.status === 401) return 'Sign in again, then try again.';
      return "Couldn't get your data. Check your connection and try again.";
    }
    const text = JSON.stringify(data, null, 2);
    const name = `Duoreels-my-data-${new Date().toISOString().slice(0, 10)}.json`;

    if (Platform.OS === 'web') {
      const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      return null;
    }

    const path = `${FileSystem.cacheDirectory}${name}`;
    await FileSystem.writeAsStringAsync(path, text);
    if (!(await Sharing.isAvailableAsync())) return "Sharing isn't available on this phone.";
    await Sharing.shareAsync(path, { mimeType: 'application/json', UTI: 'public.json', dialogTitle: 'Your Duoreels data' });
    return null;
  } catch (e) {
    await failure('export', e);
    return "Couldn't save your data. Try again.";
  }
}

/* ---------- Delete account ---------- */

/** Step 2: a 6-digit code to the email you're signed in with (never makes a new account). */
export async function sendDeleteCode(email: string): Promise<string | null> {
  try {
    const { error } = await supabase.auth.signInWithOtp({ email, options: { shouldCreateUser: false } });
    if (!error) return null;
    console.warn('[account] code failed', error.status, error.code ?? '');
    if (error.status === 429 || /rate|security purposes/i.test(error.message)) return 'Too many codes asked for. Wait a minute, then resend.';
    return "Couldn't send the code. Check your connection and try again.";
  } catch (e) {
    await failure('code', e);
    return "Couldn't send the code. Check your connection and try again.";
  }
}

/** Step 2: check the code (this refreshes the session, which is fine). */
export async function checkDeleteCode(email: string, code: string): Promise<string | null> {
  try {
    const { error } = await supabase.auth.verifyOtp({ email, token: code, type: 'email' });
    if (!error) return null;
    console.warn('[account] verify failed', error.status, error.code ?? '');
    if (error.code === 'otp_expired' || /expired|invalid/i.test(error.message)) return "That code didn't match. Check it, or resend a new one.";
    return "Couldn't check the code. Check your connection and try again.";
  } catch (e) {
    await failure('verify', e);
    return "Couldn't check the code. Check your connection and try again.";
  }
}

/** Step 3: delete on the server. Answers null when it's gone, else what to tell the person. */
export async function deleteMyAccount(): Promise<string | null> {
  try {
    const { data, error } = await supabase.functions.invoke<{ ok?: boolean }>('delete-account', { body: {} });
    if (!error && data?.ok) return null;
    const f = await failure('delete', error ?? 'empty answer');
    if (f.code === 'demo') return DEMO_CANT_DELETE;
    if (f.status === 404 || f.code === 'setup') return "Deleting isn't switched on yet. Try again later.";
    if (f.status === 401) return 'Sign in again, then try again.';
    return "Couldn't delete your account. Check your connection and try again.";
  } catch (e) {
    await failure('delete', e);
    return "Couldn't delete your account. Check your connection and try again.";
  }
}

/** Welcome shows "Your account is deleted" once (the sheets and toasts are gone by then). */
let sayGoodbye = false;
export const peekGoodbye = () => sayGoodbye;
export function takeGoodbye() {
  const s = sayGoodbye;
  sayGoodbye = false;
  return s;
}

/** After the delete: sign out here, forget everything kept on this phone. */
export async function wipeThisPhone() {
  sayGoodbye = true;
  try {
    await supabase.auth.signOut({ scope: 'local' });
  } catch (e) {
    console.warn('[account] sign out failed', e);
  }
  resetUserCaches();
  // localStorage (SQLite-backed on phones, see local-storage.native.ts) only holds the sign-in.
  try {
    globalThis.localStorage?.clear();
  } catch {
    /* nothing kept */
  }
  // Downloaded videos, saved notes, frames, the data export…
  if (Platform.OS !== 'web' && FileSystem.cacheDirectory) {
    try {
      const names = await FileSystem.readDirectoryAsync(FileSystem.cacheDirectory);
      await Promise.all(names.map((n) => FileSystem.deleteAsync(`${FileSystem.cacheDirectory}${n}`, { idempotent: true }).catch(() => {})));
    } catch {
      /* nothing cached */
    }
  }
}
