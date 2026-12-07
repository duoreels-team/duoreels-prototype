/**
 * Marketplace data (009): editors, their reviews, and the editors you saved.
 * One small shared store so Marketplace, the profile and Saved stay in sync.
 */
import { useEffect, useSyncExternalStore } from 'react';

import { onBackOnline } from '@/lib/net';
import { supabase } from '@/lib/supabase';
import { rememberPerson } from '@/lib/people';
import { onUserChange } from '@/lib/reset-caches';

export type Editor = {
  key: string;
  name: string;
  stars: number;
  style: string;
  tags: string[];
  price: number;
  projects: number;
  reels: string[];
  durations: string[];
  /** The playable reel for each cover, when there is one (real editors' uploads). */
  videos?: (string | undefined)[];
  sort: number;
  /** A prototype editor, not a real person (016): only the demo account sees these, marked SAMPLE. */
  is_sample?: boolean;
  /** A real person's editor page (017): key = their account id. */
  real?: {
    photo: string | null;
    city: string | null;
    replyTime: string;
    packages: [name: string, detail: string, price: number][];
    top: boolean;
  };
};

type RealRow = {
  id: string;
  name: string;
  avatar_url: string | null;
  city: string | null;
  headline: string;
  reply_time: string;
  tags: string[];
  packages: [string, string, number][];
  reels: { img: string; dur?: string; video?: string }[];
  plan: string;
  top: boolean;
};

/** A real editor's page as a Marketplace row. */
function fromReal(r: RealRow): Editor {
  rememberPerson(r.id, r.name, r.avatar_url);
  const reels = Array.isArray(r.reels) ? r.reels : [];
  const pk = Array.isArray(r.packages) ? r.packages : [];
  return {
    key: r.id,
    name: r.name || 'Editor',
    stars: 0,
    style: r.headline || 'Short-form editor',
    tags: r.tags ?? [],
    price: pk.length ? Math.min(...pk.map((x) => Number(x[2]) || 0)) : 0,
    projects: 0,
    reels: reels.map((x) => x.img),
    durations: reels.map((x) => x.dur ?? ''),
    videos: reels.map((x) => x.video),
    sort: 0,
    is_sample: false,
    real: { photo: r.avatar_url, city: r.city, replyTime: r.reply_time, packages: pk, top: r.top },
  };
}

export type Review = { id: string; editor_key: string; name: string; initial: string; color: string; stars: number; date_label: string; body: string; project: string };

type State = { status: 'loading' | 'ready' | 'error'; editors: Editor[]; reviews: Review[]; saved: string[] };

let state: State = { status: 'loading', editors: [], reviews: [], saved: [] };
const listeners = new Set<() => void>();
let loading: Promise<void> | null = null;
let gen = 0;
onUserChange(() => {
  gen++;
  loading = null;
  state = { status: 'loading', editors: [], reviews: [], saved: [] };
  listeners.forEach((l) => l());
});

function set(next: Partial<State>) {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
}

export function loadMarket(force = false) {
  if (loading && !force) return loading;
  const mine = gen;
  loading = (async () => {
    const [real, eds, revs, saved] = await Promise.all([
      supabase.rpc('market_editors'),
      // The sample editors: the server only returns them to the demo account (017).
      supabase.from('editors').select('*').order('is_sample').order('sort').returns<Editor[]>(),
      supabase.from('editor_reviews').select('*').order('sort').returns<Review[]>(),
      supabase.from('saved_editors').select('editor_key').order('created_at', { ascending: false }),
    ]);
    if (mine !== gen) return; // someone else signed in meanwhile
    if (real.error) console.warn('[market] real editors failed:', real.error.message);
    if (eds.error || revs.error) {
      set({ status: 'error' });
      loading = null;
      return;
    }
    set({
      status: 'ready',
      // Real editors first, then the samples.
      editors: [...((real.data as RealRow[] | null) ?? []).map(fromReal), ...(eds.data ?? []).map((e) => ({ ...e, stars: Number(e.stars) }))],
      reviews: revs.data ?? [],
      saved: (saved.data ?? []).map((s) => s.editor_key as string),
    });
  })();
  return loading;
}

// Back online after a failed load: load again by itself.
onBackOnline(() => {
  if (state.status === 'error') loadMarket(true);
});

export function useMarket() {
  const snap = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );
  useEffect(() => {
    if (snap.status !== 'ready') loadMarket();
  }, [snap.status]);
  return snap;
}

/** Heart: save or unsave an editor (saved for real). Returns the new state. */
export async function toggleSaved(key: string) {
  const was = state.saved.includes(key);
  set({ saved: was ? state.saved.filter((k) => k !== key) : [key, ...state.saved] });
  const res = was ? await supabase.from('saved_editors').delete().eq('editor_key', key) : await supabase.from('saved_editors').insert({ editor_key: key });
  if (res.error) {
    set({ saved: was ? [key, ...state.saved] : state.saved.filter((k) => k !== key) });
    return was;
  }
  return !was;
}

export function reviewsOf(key: string) {
  return state.reviews.filter((r) => r.editor_key === key);
}

/* ---------- search + filter (prototype S.mf) ---------- */

export const CATEGORIES = ['Vlog', 'Talking head', 'Food', 'Product', 'Travel', 'Gaming'];
export const PRICES = ['Under $50', 'Under $100', '$100+'];
export type Sort = 'Best match' | 'Cheapest' | 'Top rated';

export function filterEditors(list: Editor[], q: string, chips: string[], sort: Sort) {
  const needle = q.trim().toLowerCase();
  // Any chip that isn't a price is a category, including your own types from "+ New type".
  const cats = chips.filter((c) => !PRICES.includes(c));
  const prices = chips.filter((c) => PRICES.includes(c));
  let out = list.filter((e) => {
    const hay = `${e.name} ${e.style} ${e.tags.join(' ')}`.toLowerCase();
    if (needle && !needle.split(/\s+/).every((w) => hay.includes(w))) return false;
    if (cats.length && !cats.some((c) => e.tags.includes(c))) return false;
    if (prices.length) {
      const ok = prices.some((p) => (p === 'Under $50' ? e.price < 50 : p === 'Under $100' ? e.price < 100 : e.price >= 100));
      if (!ok) return false;
    }
    return true;
  });
  if (sort === 'Cheapest') out = [...out].sort((a, b) => a.price - b.price);
  if (sort === 'Top rated') out = [...out].sort((a, b) => b.stars - a.stars);
  // Real editors always come before the samples.
  return [...out].sort((a, b) => Number(!!a.is_sample) - Number(!!b.is_sample));
}
