/**
 * Real payments (part 3, 023_payments.sql), all on Stripe and all behind one switch:
 * public.app_config → payments_enabled. While it's off the app shows prices but no Pay
 * buttons and nothing to buy. Flip it in Supabase (Table Editor → app_config) and the app
 * picks it up on its next start, when it comes back to the front, or live (Realtime).
 *
 * Money never touches the app: Edge Functions make Stripe Checkout pages and Connect links,
 * the app opens them in the in-app browser and comes back through a deep link
 * (/pay-return, /connect-return). Only stripe-webhook marks anything paid.
 */
import { FunctionsHttpError } from '@supabase/supabase-js';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { AppState, Platform } from 'react-native';

import { handleSessionExpired } from '@/lib/errors';
import { buyOnApple, isAppleProduct, openAppleSubscriptions, syncApple } from '@/lib/iap';
import { isOffline, onBackOnline } from '@/lib/net';
import { supabase } from '@/lib/supabase';

/**
 * Duoreels service fee in percent, paid by the creator on top of the project price; the editor
 * gets the full price. Must match DUOREELS_FEE_PCT in supabase/functions/_shared/stripe.ts.
 */
export const DUOREELS_FEE_PCT = 5;
export const AUTO_RELEASE_DAYS = 7;

/* ---------- the switch ---------- */

let enabled = false;
let started = false;
const subs = new Set<() => void>();

async function loadSwitch() {
  const { data, error } = await supabase.from('app_config').select('value').eq('key', 'payments_enabled').maybeSingle();
  if (error) return; // table not there yet (before 023): stay off
  const next = data?.value === true;
  if (next !== enabled) {
    enabled = next;
    subs.forEach((f) => f());
  }
}

function start() {
  if (started) return;
  started = true;
  loadSwitch();
  AppState.addEventListener('change', (s) => {
    if (s === 'active') loadSwitch();
  });
  supabase
    .channel(`app-config-${Date.now()}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'app_config' }, () => loadSwitch())
    .subscribe();
}

/** Are real payments switched on? false until the server says yes. */
export function usePaymentsEnabled() {
  useEffect(start, []);
  return useSyncExternalStore(
    (cb) => {
      subs.add(cb);
      return () => subs.delete(cb);
    },
    () => enabled,
  );
}

/* ---------- calling the payment functions ---------- */

export type PayFail = 'signin' | 'off' | 'setup' | 'bad' | 'free' | 'noeditor' | 'paid' | 'same' | 'none' | 'notdone' | 'failed' | 'network' | 'soon' | 'apple';

export const PAY_FAIL_TEXT: Record<PayFail, string> = {
  signin: 'Please sign back in',
  off: 'Payments aren’t open yet',
  setup: 'Payments aren’t set up yet · try later',
  bad: 'Something’s off with this project · try again',
  free: 'Free project · nothing to pay',
  noeditor: 'Pick an editor first',
  paid: 'Already paid',
  same: 'You’re on this plan already',
  none: 'Nothing to change here',
  notdone: 'Approve the final first',
  failed: 'Stripe didn’t answer · try again',
  network: 'You’re offline · try again when you’re back',
  soon: 'Coming soon · not open in the app yet',
  apple: 'Apple didn’t finish that · try again',
};

async function call<T>(name: string, body: Record<string, unknown>): Promise<{ data: T | null; fail?: PayFail }> {
  if (isOffline()) return { data: null, fail: 'network' };
  try {
    const { data, error } = await supabase.functions.invoke<T>(name, { body });
    if (!error && data) return { data };
    if (error instanceof FunctionsHttpError) {
      let b: { code?: PayFail } | null = null;
      try {
        b = (await error.context.json()) as { code?: PayFail };
      } catch {}
      console.warn(`[${name}] failed`, error.context?.status, b?.code ?? '');
      if (b?.code === 'signin' || error.context?.status === 401) handleSessionExpired();
      if (b?.code && b.code in PAY_FAIL_TEXT) return { data: null, fail: b.code };
      if (error.context?.status === 404) return { data: null, fail: 'setup' };
      if (error.context?.status === 401) return { data: null, fail: 'signin' };
      return { data: null, fail: 'failed' };
    }
    return { data: null, fail: 'network' };
  } catch (e) {
    console.warn(`[${name}] threw`, e instanceof Error ? e.message : e);
    return { data: null, fail: 'network' };
  }
}

/**
 * Open a Stripe page in the in-app browser; resolves when the person is back in the app.
 * 'back' = Stripe sent them back (?result=…); 'closed' = they closed the browser.
 */
async function openStripe(url: string, returnUrl: string): Promise<{ back: boolean; result: string | null }> {
  const res = await WebBrowser.openAuthSessionAsync(url, returnUrl);
  if (res.type === 'success') {
    const result = Linking.parse(res.url).queryParams?.result;
    return { back: true, result: typeof result === 'string' ? result : null };
  }
  return { back: false, result: null };
}

export type PayOutcome = { ok: true; result: string | null; back: boolean } | { ok: false; fail: PayFail };

/** Creator → pay the project (price + service fee) on Stripe Checkout. Held until approval. */
export async function payProject(projectId: string): Promise<PayOutcome> {
  const returnUrl = Linking.createURL('pay-return');
  const r = await call<{ url: string }>('pay-project', { projectId, returnUrl });
  if (!r.data?.url) return { ok: false, fail: r.fail ?? 'failed' };
  const back = await openStripe(r.data.url, returnUrl);
  return { ok: true, ...back };
}

/** After approving: send the held payment to the editor. */
export async function releaseProjectPayment(projectId: string) {
  const r = await call<{ result: 'released' | 'waiting' | 'none' }>('release-payment', { projectId });
  return r.data?.result ?? null;
}

/** Dispute before release: full refund to the creator. */
export async function disputeProjectPayment(projectId: string, reason?: string) {
  const r = await call<{ result: 'refunded' | 'disputed' }>('dispute-payment', { projectId, reason });
  return r.data ? { ok: true as const, result: r.data.result } : { ok: false as const, fail: r.fail ?? 'failed' };
}

export type Product = 'vip' | 'svip' | 'ed_vip' | 'ed_svip' | 'ed_top' | 'credits_50';

/**
 * Plans and AI credits can be bought on iPhone even while Stripe payments are off: they go
 * through Apple In-App Purchase (lib/iap). Project payments keep the Stripe switch.
 */
export function usePlansEnabled() {
  const on = usePaymentsEnabled();
  return Platform.OS === 'ios' || on;
}

/**
 * Plans (monthly) and packs (once). iPhone: Apple In-App Purchase (editor plans and Top
 * aren't on Apple yet: "Coming soon"). Elsewhere: Stripe Checkout; switching needs no page.
 */
export async function buy(product: Product): Promise<PayOutcome & { switched?: boolean }> {
  if (Platform.OS === 'ios') {
    if (!isAppleProduct(product)) return { ok: false, fail: 'soon' };
    const { data } = await supabase.auth.getUser();
    if (!data.user) return { ok: false, fail: 'signin' };
    const r = await buyOnApple(product, data.user.id);
    if (r === 'done') return { ok: true, result: product === 'credits_50' ? 'credits' : 'plan', back: true };
    if (r === 'cancelled') return { ok: true, result: null, back: false };
    return { ok: false, fail: r === 'soon' ? 'soon' : 'apple' };
  }
  const returnUrl = Linking.createURL('pay-return');
  const r = await call<{ url?: string; switched?: boolean }>('buy-plan', { product, returnUrl });
  if (r.data?.switched) return { ok: true, result: 'plan', back: true, switched: true };
  if (!r.data?.url) return { ok: false, fail: r.fail ?? 'failed' };
  return { ok: true, ...(await openStripe(r.data.url, returnUrl)) };
}

/** Manage plan: Stripe's Billing Portal (cancel, card, invoices). iPhone: restore, then Apple's page. */
export async function openBillingPortal(): Promise<PayOutcome> {
  if (Platform.OS === 'ios') {
    await syncApple();
    if (await openAppleSubscriptions()) return { ok: true, result: 'plan', back: true };
    await Linking.openURL('https://apps.apple.com/account/subscriptions').catch(() => {});
    return { ok: true, result: 'plan', back: true };
  }
  const returnUrl = Linking.createURL('pay-return');
  const r = await call<{ url: string }>('billing-portal', { returnUrl });
  if (!r.data?.url) return { ok: false, fail: r.fail ?? 'failed' };
  return { ok: true, ...(await openStripe(r.data.url, returnUrl)) };
}

/** Editor → Get paid: Stripe Connect onboarding (or the Express Dashboard once set up). */
export async function openPayoutSetup(mode?: 'dashboard'): Promise<PayOutcome> {
  const returnUrl = Linking.createURL('connect-return');
  const r = await call<{ url: string }>('connect-onboard', { returnUrl, mode });
  if (!r.data?.url) return { ok: false, fail: r.fail ?? 'failed' };
  if (mode === 'dashboard') {
    await WebBrowser.openBrowserAsync(r.data.url);
    return { ok: true, result: null, back: true };
  }
  let out = await openStripe(r.data.url, returnUrl);
  // The one-time link expired before it was used: make a fresh one once.
  if (out.result === 'refresh') {
    const again = await call<{ url: string }>('connect-onboard', { returnUrl });
    if (again.data?.url) out = await openStripe(again.data.url, returnUrl);
  }
  return { ok: true, ...out };
}

/* ---------- rows ---------- */

export type PaymentStatus = 'pending' | 'paid' | 'released' | 'refunded' | 'disputed' | 'failed';

export type PaymentRow = {
  id: string;
  project_id: string | null;
  project_name: string;
  user_id: string | null;
  editor_id: string | null;
  amount_cents: number;
  fee_cents: number;
  currency: string;
  status: PaymentStatus;
  release_error: string | null;
  delivered_at: string | null;
  paid_at: string | null;
  released_at: string | null;
  refunded_at: string | null;
  disputed_at: string | null;
  created_at: string;
};

const PAY_COLUMNS = 'id, project_id, project_name, user_id, editor_id, amount_cents, fee_cents, currency, status, release_error, delivered_at, paid_at, released_at, refunded_at, disputed_at, created_at';

/** "$75" / "$21.50" from cents. */
export function centsUsd(c: number) {
  return `$${(c / 100).toFixed(c % 100 ? 2 : 0)}`;
}

/** The words for a payment's state, from the payer's or the editor's side. */
export function statusLabel(p: Pick<PaymentRow, 'status' | 'release_error'>, editorSide = false) {
  switch (p.status) {
    case 'pending':
      return 'Not finished';
    case 'paid':
      return p.release_error === 'editor_not_ready' ? (editorSide ? 'Set up payouts to get it' : 'Waiting for the editor to set up payouts') : 'Paid · held by Duoreels';
    case 'released':
      return editorSide ? 'Sent to you' : 'Sent to the editor';
    case 'refunded':
      return 'Refunded';
    case 'disputed':
      return 'Disputed · on hold';
    case 'failed':
      return 'Didn’t go through';
  }
}

/** When this payment last moved (for lists and receipts). */
export const paymentDate = (p: PaymentRow) => p.released_at ?? p.refunded_at ?? p.disputed_at ?? p.paid_at ?? p.created_at;

/** Payments I made or earned (payer or editor), newest first, live. null = loading. */
export function useMyPayments() {
  const [rows, setRows] = useState<PaymentRow[] | null>(null);
  const [error, setError] = useState(false);
  const load = useCallback(async () => {
    const { data, error: e } = await supabase.from('payments').select(PAY_COLUMNS).neq('status', 'pending').order('created_at', { ascending: false }).limit(100);
    setError(!!e);
    setRows((data as PaymentRow[]) ?? []);
  }, []);
  useEffect(() => {
    let live = true;
    const run = () => {
      supabase
        .from('payments')
        .select(PAY_COLUMNS)
        .neq('status', 'pending')
        .order('created_at', { ascending: false })
        .limit(100)
        .then(({ data, error: e }) => {
          if (!live) return;
          setError(!!e);
          setRows((data as PaymentRow[]) ?? []);
        });
    };
    run();
    const ch = supabase
      .channel(`my-payments-${Date.now()}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'payments' }, run)
      .subscribe();
    const app = AppState.addEventListener('change', (s) => s === 'active' && run());
    const offNet = onBackOnline(run);
    return () => {
      live = false;
      supabase.removeChannel(ch);
      app.remove();
      offNet();
    };
  }, []);
  return { rows, error, reload: load };
}

/** The project's live payment (the one that counts: held, sent, disputed or refunded). undefined = loading, null = none. */
export function useProjectPayment(projectId: string | undefined) {
  const [row, setRow] = useState<PaymentRow | null | undefined>(undefined);
  const [nonce, setNonce] = useState(0);
  const reload = useCallback(() => setNonce((n) => n + 1), []);
  useEffect(() => {
    if (!projectId) return;
    let live = true;
    const run = () =>
      supabase
        .from('payments')
        .select(PAY_COLUMNS)
        .eq('project_id', projectId)
        .in('status', ['paid', 'released', 'disputed', 'refunded'])
        .order('created_at', { ascending: false })
        .limit(1)
        .then(({ data }) => live && setRow(((data as PaymentRow[]) ?? [])[0] ?? null));
    run();
    const ch = supabase
      .channel(`payment-${projectId}-${Date.now()}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'payments', filter: `project_id=eq.${projectId}` }, run)
      .subscribe();
    const app = AppState.addEventListener('change', (s) => s === 'active' && run());
    return () => {
      live = false;
      supabase.removeChannel(ch);
      app.remove();
    };
  }, [projectId, nonce]);
  return { payment: row, reload };
}

/* ---------- editor payouts ---------- */

export type PayoutStatus = {
  account: null | { ready: boolean; details_submitted: boolean; payouts_enabled: boolean; transfers_active: boolean };
  balance?: { available: number; pending: number; currency: string } | null;
  payouts?: { id: string; amount: number; currency: string; status: string; arrival_date: number; created: number }[];
};

/** Payout account, balance and payouts from Stripe (connect-status). null = loading. */
export function usePayoutStatus(on: boolean) {
  const [status, setStatus] = useState<PayoutStatus | null>(null);
  const [fail, setFail] = useState<PayFail | null>(null);
  const load = useCallback(async () => {
    const r = await call<PayoutStatus>('connect-status', {});
    setFail(r.data ? null : (r.fail ?? 'failed'));
    if (r.data) setStatus(r.data);
  }, []);
  useEffect(() => {
    if (!on) return;
    let live = true;
    call<PayoutStatus>('connect-status', {}).then((r) => {
      if (!live) return;
      setFail(r.data ? null : (r.fail ?? 'failed'));
      if (r.data) setStatus(r.data);
    });
    return () => {
      live = false;
    };
  }, [on]);
  return { status, fail, reload: load };
}

/** Is my payout account ready (from the table, no Stripe call)? undefined = loading. */
export function usePayoutReady() {
  const [ready, setReady] = useState<boolean | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    supabase
      .from('payout_accounts')
      .select('details_submitted, payouts_enabled, transfers_active')
      .maybeSingle()
      .then(({ data }) => live && setReady(data ? !!(data.details_submitted && data.payouts_enabled && data.transfers_active) : null));
    return () => {
      live = false;
    };
  }, []);
  return ready;
}

/* ---------- plans ---------- */

export type SubRow = { id: string; product: 'vip' | 'svip' | 'ed_vip' | 'ed_svip'; status: string; cancel_at_period_end: boolean; current_period_end: string | null };

/** My live subscriptions (to show "Renews 1.4" / "Ends 1.4" and Manage plan). */
export function useMySubscriptions() {
  const [rows, setRows] = useState<SubRow[] | null>(null);
  useEffect(() => {
    let live = true;
    const run = () =>
      supabase
        .from('subscriptions')
        .select('id, product, status, cancel_at_period_end, current_period_end')
        .in('status', ['active', 'trialing', 'past_due'])
        .then(({ data }) => live && setRows((data as SubRow[]) ?? []));
    run();
    const ch = supabase
      .channel(`my-subs-${Date.now()}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'subscriptions' }, run)
      .subscribe();
    return () => {
      live = false;
      supabase.removeChannel(ch);
    };
  }, []);
  return rows;
}
