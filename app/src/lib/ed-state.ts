/**
 * The editor view's own page and plan (prototype S.ed, 2edde01): plan, Top for 7 days, open
 * for work, headline, reply time, packages, reels, "asked to show in my reels", chats read.
 * Saved per person in Supabase (editor_pages, 016): loaded once after sign-in, every change
 * is shown at once and saved in the background. Forgotten when someone else signs in.
 * A new account starts empty; only the demo account starts with the sample page (Leo).
 */
import { useEffect, useSyncExternalStore } from 'react';

import { onUserChange } from '@/lib/reset-caches';
import { humanError } from '@/lib/errors';
import { supabase } from '@/lib/supabase';

export type EdPlan = 'free' | 'vip' | 'svip';
export type Package = [name: string, detail: string, price: number];
/** img: a sample key (demo account) or the cover's web address; video: the reel itself (018b). */
export type Reel = { img: string; dur?: string; video?: string };

export type EdState = {
  status: 'loading' | 'ready' | 'error';
  plan: EdPlan;
  top: boolean;
  open: boolean;
  reels: Reel[];
  tags: string[];
  asked: Record<string, true>;
  page: { Headline: string; 'Reply time': string };
  pk: Package[];
  /** Chats the editor has opened (by person letter). */
  read: Record<string, true>;
};

const EMPTY: EdState = {
  status: 'loading',
  plan: 'free',
  top: false,
  open: true,
  reels: [],
  tags: [],
  asked: {},
  page: { Headline: '', 'Reply time': '' },
  pk: [],
  read: {},
};

let state: EdState = EMPTY;
let loading: Promise<void> | null = null;
let gen = 0;
const subs = new Set<() => void>();

function emit() {
  subs.forEach((f) => f());
}

onUserChange(() => {
  gen++;
  loading = null;
  state = EMPTY;
  emit();
});

type Row = {
  plan: EdPlan;
  top_until: string | null;
  open_for_work: boolean;
  headline: string;
  reply_time: string;
  tags: string[];
  packages: Package[];
  reels: Reel[];
  asked: string[];
  read_chats: string[];
};

const flags = (keys: string[] | null | undefined) => Object.fromEntries((keys ?? []).map((k) => [k, true as const]));

function fromRow(r: Row): EdState {
  return {
    status: 'ready',
    plan: r.plan ?? 'free',
    top: !!r.top_until && new Date(r.top_until).getTime() > Date.now(),
    open: r.open_for_work ?? true,
    reels: Array.isArray(r.reels) ? r.reels : [],
    tags: r.tags ?? [],
    asked: flags(r.asked),
    page: { Headline: r.headline ?? '', 'Reply time': r.reply_time ?? '' },
    pk: Array.isArray(r.packages) ? r.packages : [],
    read: flags(r.read_chats),
  };
}

/** Load your page (made empty the first time). */
export function loadEd(force = false) {
  if (loading && !force) return loading;
  const mine = gen;
  loading = (async () => {
    const { data, error } = await supabase.rpc('my_editor_page');
    if (mine !== gen) return;
    if (error || !data) {
      console.warn('[editor page] load failed:', error?.message);
      state = { ...state, status: 'error' };
      loading = null;
    } else {
      state = fromRow(data as Row);
    }
    emit();
  })();
  return loading;
}

export function useEd() {
  const snap = useSyncExternalStore(
    (cb) => {
      subs.add(cb);
      return () => subs.delete(cb);
    },
    () => state,
  );
  useEffect(() => {
    if (snap.status === 'loading') loadEd();
  }, [snap.status]);
  return snap;
}

/** Only the columns that changed. */
function toRow(next: EdState, change: Partial<EdState>) {
  const row: Partial<Row> & { top_until?: string | null; updated_at?: string } = {};
  if ('plan' in change) row.plan = next.plan;
  if ('top' in change) row.top_until = next.top ? new Date(Date.now() + 7 * 86400000).toISOString() : null;
  if ('open' in change) row.open_for_work = next.open;
  if ('reels' in change) row.reels = next.reels;
  if ('tags' in change) row.tags = next.tags;
  if ('asked' in change) row.asked = Object.keys(next.asked);
  if ('page' in change) {
    row.headline = next.page.Headline;
    row.reply_time = next.page['Reply time'];
  }
  if ('pk' in change) row.packages = next.pk;
  if ('read' in change) row.read_chats = Object.keys(next.read);
  row.updated_at = new Date().toISOString();
  return row;
}

let saving: Promise<unknown> = Promise.resolve();
let failures = 0;

/** Change it on screen now and save it. Calls onError if saving fails (the change is put back). */
export function setEd(change: Partial<EdState> | ((s: EdState) => Partial<EdState>), onError?: (msg: string) => void) {
  const before = state;
  const diff = typeof change === 'function' ? change(state) : change;
  state = { ...state, ...diff };
  emit();
  const row = toRow(state, diff);
  const mine = gen;
  saving = saving.then(async () => {
    let problem: unknown = null;
    try {
      const { data } = await supabase.auth.getSession();
      const uid = data.session?.user.id;
      if (!uid || mine !== gen) return;
      const { error } = await supabase.from('editor_pages').upsert({ owner_id: uid, ...row });
      if (error) problem = error;
    } catch (e) {
      problem = e;
    }
    if (problem && mine === gen) {
      failures++;
      console.warn('[editor page] save failed:', problem);
      state = { ...before, status: state.status };
      emit();
      onError?.(humanError(problem, 'Couldn’t save that · try again'));
    }
  });
}

/** Resolves once every change made so far has been sent: true if none of them failed. */
export async function edSaved() {
  const before = failures;
  await saving;
  return failures === before;
}

export function getEd() {
  return state;
}

/** How finished the editor's page is (prototype edPct): photo/name 10, headline, a package, reels. */
export const edPct = (s: EdState) => Math.min(100, 10 + (s.page.Headline ? 15 : 0) + (s.pk.length ? 15 : 0) + s.reels.length * 10);
/** Fee on new clients from the marketplace. */
export const edFee = (s: EdState) => (s.plan === 'svip' ? 3 : s.plan === 'vip' ? 5 : 10);

/** Editor plans (prototype EDPL). */
export const EDPL: [id: 'vip' | 'svip' | 'week', name: string, price: string, detail: string][] = [
  ['vip', 'Editor VIP', '$29 / mo', 'Fee on new clients 10% → 5% · see who viewed you · AI to-do list from notes'],
  ['svip', 'Editor SVIP', '$99 / mo', 'Everything in VIP · first in Find editors · fee 3%'],
  ['week', 'Top for 7 days', '$9.99', 'One week first in Find editors · no plan needed'],
];

/* ---------- editor inbox (prototype S.edInbox / S.edActivity) ---------- */

export type EdMsg = { by: string; proj?: string; t: string; time: string; u?: boolean; mk?: boolean };

/** DEMO ACCOUNT ONLY. 'M' is the creator (you, seen from the editor's side). mk = asked about you in the Marketplace. */
export const ED_INBOX: EdMsg[] = [
  { by: 'M', proj: 'Morning routine', t: 'Notes on v3 are in. Mostly small stuff!', time: '2h', u: true },
  { by: 'A', t: 'Saw your reels. Free for a café vlog next week?', time: '4h', u: true, mk: true },
  { by: 'M', proj: 'Café opening', t: 'Watching v2 tonight.', time: 'Tue' },
  { by: 'R', t: 'What would 3 product reels cost?', time: '5h', u: true, mk: true },
  { by: 'T', t: 'Do you do wedding teasers? Budget about $150.', time: 'Mon', mk: true },
  { by: 'M', proj: 'Latte afternoon', t: 'Approved · $45 is on its way', time: '10.30' },
];

export type EdAct = { by: string; t: string; p: string; tag?: [string, 'violet' | 'grey']; open?: string; unread?: boolean };

/** DEMO ACCOUNT ONLY. */
export const ED_ACTIVITY: EdAct[] = [
  { by: 'M', t: 'Maya sent 3 notes on v3', p: 'Morning routine · 2 h ago', tag: ['3 NEW NOTES', 'violet'], open: 'mr', unread: true },
  { by: 'M', t: 'Maya invited you', p: 'Street food tour · $85 · today', open: 'join', unread: true },
  { by: 'M', t: 'Maya is reviewing v2', p: 'Café opening · Tue' },
  { by: 'M', t: 'Maya approved Latte afternoon', p: '$45 paid · 10.30', tag: ['PAID', 'grey'], open: 'c1' },
];

/** DEMO ACCOUNT ONLY. Demo replies in a chat opened from the editor side (prototype msgs.M + thread reply). */
export const ED_THREAD: Record<string, { me: boolean; t: string }[]> = {
  M: [
    { me: false, t: 'Hi Leo! Footage for Morning routine is up.' },
    { me: true, t: 'Got it, v1 by Friday.' },
    { me: false, t: 'Notes on v3 are in. Mostly small stuff!' },
  ],
};
export const ED_REPLY = 'Perfect, thank you! Footage comes tonight.';
