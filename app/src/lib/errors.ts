/**
 * One place that turns Supabase / Storage / Edge Function / network errors into short,
 * friendly lines. Never show error.message to people: call humanError(e) instead.
 * Messages our own SQL functions already write for people are allowed through (HUMAN).
 */
import { router } from 'expo-router';

import { isOffline } from '@/lib/net';
import { supabase } from '@/lib/supabase';

export type ErrorKind = 'offline' | 'storageFull' | 'tooBig' | 'session' | 'rate' | 'human' | 'unknown';

export const ERROR_TEXT: Record<Exclude<ErrorKind, 'human'>, string> = {
  offline: 'You’re offline',
  storageFull: 'Your storage is full · free up space or upgrade',
  tooBig: 'That file is over 50 MB · try a shorter clip',
  session: 'Please sign back in',
  rate: 'Too many tries · wait a minute',
  unknown: 'Something went wrong · try again',
};

/** Server messages that are already written for people (raise exception in app/supabase/*.sql). */
const HUMAN = [
  /^No one with that @username$/,
  /^That is you$/,
  /^This editor isn.t taking work right now$/,
  /^Type an email or @username$/,
  /^You can.t be your own editor$/,
  /^You can.t message this person yet$/,
  /^Slow down · try again in a minute$/,
  /^Message is too long$/,
];

type Errorish = { message?: unknown; status?: unknown; statusCode?: unknown; code?: unknown; name?: unknown; context?: { status?: unknown } } | null | undefined;

function parts(e: unknown) {
  const x = (typeof e === 'object' ? e : null) as Errorish;
  const message = typeof e === 'string' ? e : String(x?.message ?? '');
  const status = Number(x?.status ?? x?.statusCode ?? x?.context?.status ?? 0) || 0;
  const code = String(x?.code ?? '');
  const name = String(x?.name ?? '');
  return { message, status, code, name };
}

export function isNetworkError(e: unknown) {
  const { message, name } = parts(e);
  return (
    /network request failed|failed to fetch|network ?error|fetch failed|load failed|timed? ?out|internet connection|offline/i.test(message) ||
    name === 'FunctionsFetchError' ||
    name === 'AuthRetryableFetchError'
  );
}

export function isSessionError(e: unknown) {
  const { message, code } = parts(e);
  return (
    /jwt expired|invalid jwt|jwt.*(malformed|invalid)|refresh token|session (expired|missing|not found)|not signed in|need to be signed in/i.test(message) ||
    code === 'PGRST301' ||
    code === 'PGRST303' ||
    code === 'session_not_found' ||
    code === 'refresh_token_not_found' ||
    code === 'bad_jwt'
  );
}

export function errorKind(e: unknown): ErrorKind {
  if (!e) return 'unknown';
  const { message, status, code } = parts(e);
  if (HUMAN.some((r) => r.test(message.trim()))) return 'human';
  if (isOffline() || isNetworkError(e)) return 'offline';
  if (isSessionError(e)) return 'session';
  if (status === 429 || code === 'over_request_rate_limit' || /rate limit|too many requests/i.test(message)) return 'rate';
  if (status === 413 || /maximum allowed size|payload too large|too large|over the 50 MB/i.test(message)) return 'tooBig';
  if (status === 402 || /quota|storage.*(full|limit)|exceeded.*(storage|space)|insufficient storage/i.test(message)) return 'storageFull';
  return 'unknown';
}

/** The line to show for any error. `fallback` replaces the generic "Something went wrong". */
export function humanError(e: unknown, fallback?: string) {
  const kind = errorKind(e);
  if (kind === 'human') return parts(e).message.trim();
  if (kind === 'unknown' && fallback) return fallback;
  return ERROR_TEXT[kind];
}

let signingOut = false;
/** Session expired: forget it on this phone and go to Sign in. */
export async function handleSessionExpired() {
  if (signingOut) return;
  signingOut = true;
  try {
    await supabase.auth.signOut({ scope: 'local' });
  } catch {
    // already gone
  }
  setTimeout(() => {
    signingOut = false;
    try {
      router.replace('/sign-in');
    } catch {
      // the guard sends signed-out people to Welcome anyway
    }
  }, 300);
}

type ToastFn = (text: string, undo?: () => void, icon?: boolean, ms?: number, label?: string) => void;

/**
 * The inline (toast) error for an action: a friendly line, a Retry button when `retry` is
 * given, and Sign in when the session is gone.
 */
export function toastError(toast: ToastFn, e: unknown, opts: { retry?: () => void; fallback?: string } = {}) {
  const kind = errorKind(e);
  if (__DEV__ && kind !== 'human') console.warn('[error]', parts(e).message || e);
  toast(humanError(e, opts.fallback), opts.retry, false, opts.retry ? 5000 : 2800, 'Retry');
  if (kind === 'session') handleSessionExpired();
}
