/**
 * The editor's own demo state (prototype S.ed, 2edde01): plan, Top for 7 days, open for
 * work, page, packages, reels, "asked to show in my reels", and the editor inbox.
 * Kept in memory for the session — plans are a no-charge demo, like the creator plans.
 */
import { useSyncExternalStore } from 'react';

export type EdPlan = 'free' | 'vip' | 'svip';
export type Package = [name: string, detail: string, price: number];

export type EdState = {
  plan: EdPlan;
  top: boolean;
  open: boolean;
  reels: number;
  asked: Record<string, true>;
  page: { Headline: string; 'Reply time': string };
  pk: Package[];
  /** Chats the editor has opened (by person letter). */
  read: Record<string, true>;
};

let state: EdState = {
  plan: 'free',
  top: false,
  open: true,
  reels: 4,
  asked: {},
  page: { Headline: 'Short-form editor · Reels, vlogs', 'Reply time': 'Usually within 1–2 h' },
  pk: [
    ['Short', '≤ 60 s · 2 rounds', 60],
    ['Long', '1–5 min · 3 rounds', 140],
  ],
  read: {},
};
const subs = new Set<() => void>();

export function useEd() {
  return useSyncExternalStore(
    (cb) => {
      subs.add(cb);
      return () => subs.delete(cb);
    },
    () => state,
  );
}

export function setEd(change: Partial<EdState> | ((s: EdState) => Partial<EdState>)) {
  state = { ...state, ...(typeof change === 'function' ? change(state) : change) };
  subs.forEach((f) => f());
}

export function getEd() {
  return state;
}

/** How finished the editor's page is (prototype edPct). */
export const edPct = (s: EdState) => Math.min(100, 10 + s.reels * 15);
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

/** 'M' is the creator (you, seen from the editor's side). mk = asked about you in the Marketplace. */
export const ED_INBOX: EdMsg[] = [
  { by: 'M', proj: 'Morning routine', t: 'Notes on v3 are in. Mostly small stuff!', time: '2h', u: true },
  { by: 'A', t: 'Saw your reels. Free for a café vlog next week?', time: '4h', u: true, mk: true },
  { by: 'M', proj: 'Café opening', t: 'Watching v2 tonight.', time: 'Tue' },
  { by: 'R', t: 'What would 3 product reels cost?', time: '5h', u: true, mk: true },
  { by: 'T', t: 'Do you do wedding teasers? Budget about $150.', time: 'Mon', mk: true },
  { by: 'M', proj: 'Latte afternoon', t: 'Approved · $45 is on its way', time: '10.30' },
];

export type EdAct = { by: string; t: string; p: string; tag?: [string, 'violet' | 'grey']; open?: string; unread?: boolean };

export const ED_ACTIVITY: EdAct[] = [
  { by: 'M', t: 'Maya sent 3 notes on v3', p: 'Morning routine · 2 h ago', tag: ['3 NEW NOTES', 'violet'], open: 'mr', unread: true },
  { by: 'M', t: 'Maya invited you', p: 'Street food tour · $85 · today', open: 'join', unread: true },
  { by: 'M', t: 'Maya is reviewing v2', p: 'Café opening · Tue' },
  { by: 'M', t: 'Maya approved Latte afternoon', p: '$45 paid · 10.30', tag: ['PAID', 'grey'], open: 'c1' },
];

/** Demo replies in a chat opened from the editor side (prototype msgs.M + thread reply). */
export const ED_THREAD: Record<string, { me: boolean; t: string }[]> = {
  M: [
    { me: false, t: 'Hi Leo! Footage for Morning routine is up.' },
    { me: true, t: 'Got it, v1 by Friday.' },
    { me: false, t: 'Notes on v3 are in. Mostly small stuff!' },
  ],
};
export const ED_REPLY = 'Perfect, thank you! Footage comes tonight.';
