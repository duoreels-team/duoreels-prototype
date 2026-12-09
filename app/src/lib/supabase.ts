import '@/lib/local-storage';

import { createClient } from '@supabase/supabase-js';
import { AppState, Platform } from 'react-native';

const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;
const supabaseKey = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

if (!supabaseUrl || !supabaseKey) {
  throw new Error(
    'Missing Supabase settings. Add EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY to app/.env, then restart "npx expo start".',
  );
}

export const supabase = createClient(supabaseUrl, supabaseKey, {
  auth: {
    storage: localStorage,
    autoRefreshToken: true,
    persistSession: true,
    // Web: Google / Apple sign-in come back with the session in the URL.
    detectSessionInUrl: Platform.OS === 'web',
  },
});

// Only refresh the sign-in token while the app is open on screen.
if (Platform.OS !== 'web') {
  AppState.addEventListener('change', (state) => {
    if (state === 'active') {
      supabase.auth.startAutoRefresh();
    } else {
      supabase.auth.stopAutoRefresh();
    }
  });
}

export type Role = 'creator' | 'editor';

export type Profile = {
  id: string;
  name: string;
  role: Role;
  /** The views this account has (020): the one picked at sign-up, plus any added in Me. */
  roles?: Role[];
  avatar_url: string | null;
  /** The editor view's own photo (029); undefined until 029 has been run. */
  editor_avatar_url?: string | null;
  /** Empty until "Set up your profile" is finished. */
  onboarded_at: string | null;
  // From 009 (optional until it has been run).
  city?: string | null;
  /** Your own project types ("+ New type"), 011. */
  my_types?: string[];
  bio?: string | null;
  plan?: 'free' | 'vip' | 'svip';
  trial_ends_at?: string | null;
  ai_credits?: number;
  notify_on?: boolean;
  quiet_start?: string;
  quiet_end?: string;
  notify_versions?: boolean;
  notify_replies?: boolean;
  notify_more_time?: boolean;
  notify_messages?: boolean;
  notify_payments?: boolean;
  // From 025: invites and joins, and the phone's time zone (quiet hours for push).
  notify_invites?: boolean;
  tz?: string | null;
  // From 016.
  username?: string | null;
  language?: string;
  payment_method?: string | null;
  /** Not a column: true only for the team's demo account (is_demo_account(), 016). */
  is_demo?: boolean;
  // From 024: the terms version you agreed to, and when.
  agreed_terms_version?: string | null;
  agreed_at?: string | null;
};
