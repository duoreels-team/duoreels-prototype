/**
 * Me: profile saving, real storage sizes, AI credits. (Payments: lib/payments.)
 */
import { useCallback, useEffect, useState } from 'react';

import { supabase, type Profile } from '@/lib/supabase';
import { useAuth } from '@/providers/auth-provider';

/* ---------- profile ---------- */

export function useSaveProfile() {
  const { session, reloadProfile } = useAuth();
  return useCallback(
    async (fields: Partial<Profile>) => {
      if (!session) return "You're signed out.";
      const { error } = await supabase.from('profiles').update(fields).eq('id', session.user.id);
      if (error) return /network|fetch/i.test(error.message) ? "Can't reach Duoreels. Check your connection." : "Couldn't save that. Try again.";
      await reloadProfile();
      return null;
    },
    [session, reloadProfile],
  );
}

/* ---------- storage (real file sizes in "project-files") ---------- */

export type PlanKey = 'free' | 'vip' | 'svip';

/** The prototype's PLANS: Free by default, VIP = Creator $7.99, SVIP = Studio $19.99. */
export const PLANS: Record<PlanKey, { name: string; tier: string; price: string; short: string; gb: number; gbLabel: string; credits: number | null; ai: string }> = {
  free: { name: 'Free', tier: 'FREE', price: '$0', short: '10 GB · 3 active projects', gb: 10, gbLabel: '10 GB', credits: 3, ai: 'a month · Tidy up, AI write' },
  vip: { name: 'Creator', tier: 'VIP', price: '$7.99', short: '100 GB · unlimited projects · 30 AI credits a month', gb: 100, gbLabel: '100 GB', credits: 30, ai: 'a month · Tidy up, AI write' },
  svip: { name: 'Studio', tier: 'SVIP', price: '$19.99', short: '1 TB · 3 seats · AI 4K included', gb: 1000, gbLabel: '1 TB', credits: null, ai: 'Tidy up, AI write, AI 4K' },
};

/** The plan's slanted tag: FREE grey, VIP violet, SVIP violet → blue. */
export function tierTone(k: PlanKey) {
  return k === 'svip' ? 'svip' : k === 'vip' ? 'violet' : 'grey';
}


export function planOf(p?: { plan?: string } | null): PlanKey {
  return p?.plan === 'vip' || p?.plan === 'svip' ? p.plan : 'free';
}

/** "12 left a month · Tidy up, AI write" / "Unlimited · …" */
export function creditsLine(plan: PlanKey, left?: number) {
  const P = PLANS[plan];
  return P.credits === null ? `Unlimited · ${P.ai}` : `${left ?? P.credits} left · ${P.credits} ${P.ai}`;
}

export function gb(bytes: number) {
  const g = bytes / 1e9;
  if (g >= 10) return `${Math.round(g)} GB`;
  if (g >= 1) return `${g.toFixed(1)} GB`;
  const m = bytes / 1e6;
  return m >= 1 ? `${Math.round(m)} MB` : bytes ? '< 1 MB' : '0 GB';
}

export function useStorage() {
  const [rows, setRows] = useState<{ folder: string; bytes: number }[] | null>(null);
  const load = useCallback(async () => {
    const { data } = await supabase.rpc('my_storage');
    setRows(((data as { folder: string; bytes: number }[]) ?? []).map((r) => ({ folder: r.folder, bytes: Number(r.bytes) })));
  }, []);
  useEffect(() => {
    let live = true;
    supabase.rpc('my_storage').then(({ data }) => {
      if (live) setRows(((data as { folder: string; bytes: number }[]) ?? []).map((r) => ({ folder: r.folder, bytes: Number(r.bytes) })));
    });
    return () => {
      live = false;
    };
  }, []);
  const by = (f: string[]) => (rows ?? []).filter((r) => f.includes(r.folder)).reduce((s, r) => s + r.bytes, 0);
  const total = (rows ?? []).reduce((s, r) => s + r.bytes, 0);
  return { loading: rows === null, total, footage: by(['footage', 'references']), notes: by(['notes', 'voice']), other: total - by(['footage', 'references', 'notes', 'voice']), reload: load };
}

/** The shared price formatter lives with money() in lib/review. */
export { usd } from '@/lib/review';

/* ---------- AI credits ---------- */

/** Must match public.ai_spend (014/015 SQL), which takes the credits on the server. */
export const AI_COST = { tidy: 1, ai_write: 1, translate: 1, todo: 1, brief: 1, ai_4k: 5 } as const;
export const AI_LABEL: Record<string, string> = { tidy: 'Tidy up', ai_write: 'AI write', translate: 'Translate', todo: 'AI to-do list', brief: 'AI brief', ai_4k: 'AI 4K', top_up: 'Credits added' };

