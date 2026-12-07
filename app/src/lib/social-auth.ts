/**
 * Continue with Apple / Continue with Google (welcome screen).
 *
 *  • Apple (iPhone only): the system sheet (expo-apple-authentication), then Supabase checks
 *    Apple's id token (signInWithIdToken) with a one-time nonce: Apple gets its sha-256, Supabase
 *    the raw one. Apple only gives the name the very first time, so we keep it then. The one-time
 *    authorization code goes to the apple-token Edge Function (best effort) so Delete account can
 *    revoke Sign in with Apple later. In Expo Go that step fails quietly (the code is Expo Go's).
 *  • Google: Supabase's OAuth page in an in-app browser (expo-web-browser), back to
 *    <app>/auth-callback (exp://…/--/auth-callback in Expo Go, duoreels://auth-callback in the
 *    app). The client uses Supabase's default (implicit) flow, so the session comes back in the
 *    URL fragment; a "?code=" (PKCE) answer is handled too. Email codes are unaffected.
 *  • New people land on "Set up your profile" like email sign-ups: the root layout sends anyone
 *    whose profile has no onboarded_at there.
 *
 * Every function returns null when it worked or was cancelled, else a short friendly message.
 */
import * as AppleAuthentication from 'expo-apple-authentication';
import * as Crypto from 'expo-crypto';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { Platform } from 'react-native';

import { supabase } from '@/lib/supabase';

const OOPS = 'Something went wrong. Try again.';
const OFFLINE = "Can't reach Duoreels. Check your connection and try again.";

function friendly(e: unknown) {
  const m = String((e as Error)?.message ?? e ?? '').toLowerCase();
  if (/network|fetch|timed out|offline/.test(m)) return OFFLINE;
  return OOPS;
}

/* ---------- Apple ---------- */

/** Sign in with Apple is there (iPhone/iPad only). */
export async function appleAvailable() {
  if (Platform.OS !== 'ios') return false;
  try {
    return await AppleAuthentication.isAvailableAsync();
  } catch {
    return false;
  }
}

export async function signInWithApple(): Promise<string | null> {
  const raw = `${Crypto.randomUUID()}${Crypto.randomUUID()}`;
  const hashed = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, raw);

  let cred: AppleAuthentication.AppleAuthenticationCredential;
  try {
    cred = await AppleAuthentication.signInAsync({
      requestedScopes: [AppleAuthentication.AppleAuthenticationScope.FULL_NAME, AppleAuthentication.AppleAuthenticationScope.EMAIL],
      nonce: hashed,
    });
  } catch (e) {
    if ((e as { code?: string })?.code === 'ERR_REQUEST_CANCELED') return null;
    return "Apple sign-in didn't finish. Try again.";
  }
  if (!cred.identityToken) return "Apple sign-in didn't finish. Try again.";

  try {
    const { data, error } = await supabase.auth.signInWithIdToken({ provider: 'apple', token: cred.identityToken, nonce: raw });
    if (error || !data.user) {
      if (error) console.warn('[apple] sign-in failed:', error.status, error.code);
      return /provider.*(not enabled|disabled)|unsupported/i.test(error?.message ?? '') ? "Apple sign-in isn't switched on yet. Use email for now." : friendly(error);
    }

    // Apple gives the name only the first time: keep it while the profile isn't set up yet.
    const n = cred.fullName;
    const full = [n?.givenName, n?.familyName].filter(Boolean).join(' ').trim();
    if (full) {
      await supabase.auth.updateUser({ data: { full_name: full, name: full, given_name: n?.givenName ?? null, family_name: n?.familyName ?? null } }).catch(() => {});
      await supabase.from('profiles').update({ name: full }).eq('id', data.user.id).is('onboarded_at', null);
    }

    // So Delete account can revoke Sign in with Apple. Fire and forget.
    if (cred.authorizationCode) {
      supabase.functions.invoke('apple-token', { body: { code: cred.authorizationCode } }).catch(() => {});
    }
    return null;
  } catch (e) {
    return friendly(e);
  }
}

/* ---------- Google ---------- */

const handled = new Set<string>();

/** The OAuth answer (deep link or in-app browser result) → a Supabase session. */
export async function completeAuthFromUrl(url: string): Promise<string | null> {
  const q = url.includes('?') ? url.slice(url.indexOf('?') + 1).split('#')[0] : '';
  const h = url.includes('#') ? url.slice(url.indexOf('#') + 1) : '';
  const params = new URLSearchParams(q);
  new URLSearchParams(h).forEach((v, k) => params.set(k, v));

  const err = params.get('error_description') || params.get('error');
  if (err) {
    console.warn('[google] provider error:', err);
    return /access_denied|cancel/i.test(err) ? null : OOPS;
  }
  const code = params.get('code');
  const access = params.get('access_token');
  const refresh = params.get('refresh_token');
  const key = code ?? access ?? '';
  if (!key) return null; // nothing to do (e.g. opened by hand)
  if (handled.has(key)) return null;
  handled.add(key);

  try {
    const { error } = code
      ? await supabase.auth.exchangeCodeForSession(code)
      : await supabase.auth.setSession({ access_token: access!, refresh_token: refresh ?? '' });
    if (error) {
      console.warn('[google] session failed:', error.status, error.code);
      return friendly(error);
    }
    return null;
  } catch (e) {
    return friendly(e);
  }
}

/** Web only: the page came back from Google with the session in the address. */
export function completeWebOAuth() {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return;
  const { href, hash, pathname, search } = window.location;
  if (!/access_token=|error_description=/.test(hash) && !/[?&]code=/.test(search)) return;
  completeAuthFromUrl(href);
  try {
    const url = new URL(href);
    url.searchParams.delete('code');
    window.history.replaceState(null, '', pathname + url.search);
  } catch {}
}

/** Is this sign-in provider switched on in Supabase? (Unknown → yes, let it try.) */
async function providerOn(name: 'google' | 'apple') {
  try {
    const res = await fetch(`${process.env.EXPO_PUBLIC_SUPABASE_URL}/auth/v1/settings`, {
      headers: { apikey: process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? '' },
    });
    if (!res.ok) return true;
    const s = (await res.json()) as { external?: Record<string, boolean> };
    return s.external?.[name] !== false;
  } catch {
    return true;
  }
}

export async function signInWithGoogle(): Promise<string | null> {
  try {
    if (!(await providerOn('google'))) return "Google sign-in isn't switched on yet. Use email for now.";
    if (Platform.OS === 'web') {
      // Whole-page redirect back to this page; completeWebOAuth() picks it up.
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: window.location.origin + window.location.pathname },
      });
      return error ? googleError(error) : null;
    }

    const redirectTo = Linking.createURL('auth-callback');
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo, skipBrowserRedirect: true },
    });
    if (error || !data?.url) return googleError(error);

    const res = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
    if (res.type !== 'success') return null; // closed or cancelled
    return await completeAuthFromUrl(res.url);
  } catch (e) {
    return friendly(e);
  }
}

function googleError(error: { message?: string; status?: number; code?: string } | null) {
  if (error) console.warn('[google] start failed:', error.status, error.code);
  return /provider.*(not enabled|disabled)|unsupported/i.test(error?.message ?? '') ? "Google sign-in isn't switched on yet. Use email for now." : friendly(error);
}
