/**
 * Privacy Policy + Terms of Service agreement (Part 4, supabase/024_terms_agreement.sql).
 *
 *  • Sign-up: the "I agree…" tick on Welcome and Sign in with email. It's remembered for this
 *    run of the app (Welcome → Sign in), and written to this phone (localStorage) as a pending
 *    agreement, because the profile is only reachable once you're signed in. Right after
 *    sign-in, <TermsGate> sends it with agree_terms() (profiles.agreed_terms_version / agreed_at).
 *  • Later changes: bump CURRENT_TERMS_VERSION here AND app_config.current_terms_version.
 *    Anyone whose profile says otherwise sees "We updated our terms" once (<TermsGate>).
 */
import { useSyncExternalStore } from 'react';

import { supabase } from '@/lib/supabase';

/** The version of legal/terms.md + legal/privacy.md this build ships (their effective date). */
export const CURRENT_TERMS_VERSION = '2026-12-07';

const PENDING_KEY = 'duoreels.pendingTerms';

/* ---------- the sign-up tick (shared by Welcome and Sign in) ---------- */

// Starts unticked each time the app opens; the pending copy survives a reload (web Google sign-in).
let ticked = false;
const listeners = new Set<() => void>();

function readPending(): string | null {
  try {
    return globalThis.localStorage?.getItem(PENDING_KEY) ?? null;
  } catch {
    return null;
  }
}

export function setAgreedTick(on: boolean) {
  ticked = on;
  try {
    if (on) globalThis.localStorage?.setItem(PENDING_KEY, CURRENT_TERMS_VERSION);
    else globalThis.localStorage?.removeItem(PENDING_KEY);
  } catch {
    // No storage: the tick still works for this run of the app.
  }
  listeners.forEach((l) => l());
}

export function useAgreedTick(): [boolean, (on: boolean) => void] {
  const on = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => ticked,
  );
  return [on, setAgreedTick];
}

/* ---------- the server side ---------- */

/** Saves "agreed to version X, now" on your profile. True when it worked. */
export async function agreeTerms(version: string): Promise<boolean> {
  const { error } = await supabase.rpc('agree_terms', { p_version: version });
  if (error) console.warn('[terms] agree failed:', error.message);
  return !error;
}

/** Signed in with a tick still waiting on this phone: save it. True if something was saved. */
export async function sendPendingAgreement(): Promise<boolean> {
  const version = readPending();
  if (!version) return false;
  const ok = await agreeTerms(version);
  if (ok) {
    try {
      globalThis.localStorage?.removeItem(PENDING_KEY);
    } catch {}
    ticked = false;
    listeners.forEach((l) => l());
  }
  return ok;
}

/** app_config.current_terms_version, or null if it isn't set (024 not run yet) or unreachable. */
export async function loadCurrentTermsVersion(): Promise<string | null> {
  const { data, error } = await supabase.from('app_config').select('value').eq('key', 'current_terms_version').maybeSingle();
  if (error || !data) return null;
  return typeof data.value === 'string' && data.value ? data.value : null;
}
