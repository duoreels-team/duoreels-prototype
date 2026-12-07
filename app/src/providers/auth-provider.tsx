import type { Session } from '@supabase/supabase-js';
import { createContext, use, useCallback, useEffect, useLayoutEffect, useRef, useState, type PropsWithChildren } from 'react';

import { forgetPushToken } from '@/lib/push';
import { resetUserCaches } from '@/lib/reset-caches';
import { supabase, type Profile } from '@/lib/supabase';

/** The profile row plus whether this is the team's demo account (the server decides, 016). */
async function loadProfile(id: string) {
  const [row, demo] = await Promise.all([
    supabase.from('profiles').select('*').eq('id', id).maybeSingle(),
    supabase.rpc('is_demo_account'),
  ]);
  if (demo.error) console.warn('[profile] demo check failed:', demo.error.message);
  return { data: row.data ? ({ ...row.data, is_demo: demo.data === true } as Profile) : null, error: row.error };
}

type ProfileState =
  | { status: 'idle' } // signed out
  | { status: 'loading'; userId: string }
  | { status: 'ready'; userId: string; profile: Profile }
  | { status: 'error'; userId: string };

type AuthContextValue = {
  session: Session | null;
  profile: Profile | null;
  isLoading: boolean;
  /** 'loading' | 'ready' | 'error' once signed in. */
  profileStatus: ProfileState['status'];
  reloadProfile: () => Promise<void>;
  sendCode: (email: string) => Promise<string | null>;
  verifyCode: (email: string, code: string) => Promise<string | null>;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth() {
  const value = use(AuthContext);
  if (!value) {
    throw new Error('useAuth must be used inside <AuthProvider>');
  }
  return value;
}

/** Short, plain wording for anything that goes wrong while signing in. */
export function friendlyAuthError(error: { message?: string; status?: number; code?: string } | null): string | null {
  if (!error) return null;
  const message = (error.message ?? '').toLowerCase();
  const code = error.code ?? '';
  if (code === 'otp_expired' || message.includes('expired') || message.includes('invalid')) {
    return "That code didn't match. Check it, or resend a new one.";
  }
  if (code === 'over_email_send_rate_limit' || error.status === 429 || message.includes('rate limit') || message.includes('security purposes')) {
    return 'Too many codes asked for. Wait a minute, then resend.';
  }
  if (message.includes('network') || message.includes('fetch') || message.includes('timed out')) {
    return "Can't reach Duoreels. Check your connection and try again.";
  }
  if (message.includes('email') && message.includes('valid')) {
    return 'That email looks off. Check it and try again.';
  }
  return 'Something went wrong. Try again.';
}

export function AuthProvider({ children }: PropsWithChildren) {
  const [session, setSession] = useState<Session | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [profileState, setProfileState] = useState<ProfileState>({ status: 'idle' });

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setIsLoading(false);
    });

    const { data } = supabase.auth.onAuthStateChange((_event, newSession) => {
      setSession(newSession);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  const userId = session?.user.id;

  // A different person (or nobody) is signed in now: forget everything the last one loaded,
  // so nothing of theirs can show for a moment (saved editors, files, links, editor page…).
  // (Signing out unmounts the whole app first, so the next person always starts clean.)
  const lastUser = useRef<string | undefined>(undefined);
  useLayoutEffect(() => {
    if (lastUser.current !== undefined && lastUser.current !== userId) resetUserCaches();
    lastUser.current = userId;
  }, [userId]);

  // Refresh the profile in place. Once it has loaded, it never goes back to "loading" or
  // "error": the root layout swaps the whole app for a spinner then, which unmounts every
  // screen and drops you on Home (that was the "AI / + New type sends me Home" bug).
  const fetchProfile = useCallback(async (id: string) => {
    try {
      const { data, error } = await loadProfile(id);
      if (error || !data) {
        if (error) console.warn('[profile] refresh failed:', error.message);
        setProfileState((s) => (s.status === 'ready' && s.userId === id ? s : { status: 'error', userId: id }));
      } else {
        setProfileState({ status: 'ready', userId: id, profile: data as Profile });
      }
    } catch (e) {
      console.warn('[profile] refresh failed:', e);
      setProfileState((s) => (s.status === 'ready' && s.userId === id ? s : { status: 'error', userId: id }));
    }
  }, []);

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    loadProfile(userId).then(({ data, error }) => {
        if (cancelled) return;
        setProfileState(
          error || !data
            ? { status: 'error', userId }
            : { status: 'ready', userId, profile: data as Profile },
        );
      });
    return () => {
      cancelled = true;
    };
  }, [userId]);

  // Only trust profile state that belongs to whoever is signed in right now.
  const current: ProfileState =
    !userId
      ? { status: 'idle' }
      : profileState.status !== 'idle' && profileState.userId === userId
        ? profileState
        : { status: 'loading', userId };

  const value: AuthContextValue = {
    session,
    profile: current.status === 'ready' ? current.profile : null,
    isLoading,
    profileStatus: current.status,
    async reloadProfile() {
      if (!userId) return;
      // Only show the spinner when there's nothing to show yet (first load, or after an error).
      setProfileState((s) => (s.status === 'ready' && s.userId === userId ? s : { status: 'loading', userId }));
      await fetchProfile(userId);
    },
    async sendCode(email) {
      try {
        const { error } = await supabase.auth.signInWithOtp({
          email: email.trim(),
          options: { shouldCreateUser: true },
        });
        return friendlyAuthError(error);
      } catch (e) {
        return friendlyAuthError(e as Error);
      }
    },
    async verifyCode(email, code) {
      try {
        const { error } = await supabase.auth.verifyOtp({ email: email.trim(), token: code, type: 'email' });
        return friendlyAuthError(error);
      } catch (e) {
        return friendlyAuthError(e as Error);
      }
    },
    async signOut() {
      // This phone stops getting this account's pushes (needs the session, so first).
      await forgetPushToken();
      await supabase.auth.signOut();
    },
  };

  return <AuthContext value={value}>{children}</AuthContext>;
}
