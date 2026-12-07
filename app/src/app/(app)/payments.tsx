/**
 * Payments and earnings (prototype V.payments), from real Stripe payments (public.payments, 023):
 * this month, what's held, history (tap → receipt).
 * Creator: what you paid. Editor view: what you earned, and Get paid — Stripe payouts
 * (set up, balance, payouts to your bank), only while payments are switched on.
 */
import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Avatar } from '@/components/brand/bits';
import { Icon } from '@/components/brand/icons';
import { InlineError } from '@/components/brand/error-state';
import { PageTop } from '@/components/brand/top-bar';
import { Color, Font, Space } from '@/constants/brand';
import {
  AUTO_RELEASE_DAYS,
  centsUsd,
  DUOREELS_FEE_PCT,
  openPayoutSetup,
  PAY_FAIL_TEXT,
  paymentDate,
  statusLabel,
  useMyPayments,
  usePaymentsEnabled,
  usePayoutStatus,
  type PaymentRow,
} from '@/lib/payments';
import { myId } from '@/lib/people';
import { shortDate } from '@/lib/review';
import { useOverlay } from '@/providers/overlay-provider';
import { useViewRole } from '@/providers/view-role';

export default function PaymentsScreen() {
  const insets = useSafeAreaInsets();
  const editorView = useViewRole().role === 'editor';
  const on = usePaymentsEnabled();
  const { rows, error, reload } = useMyPayments();
  const me = myId();

  // Mine from this side: what I paid (creator) or earned (editor view).
  const list = (rows ?? []).filter((p) => (editorView ? p.editor_id === me : p.user_id === me) && p.status !== 'failed');
  const now = new Date();
  const counted = (p: PaymentRow) => (editorView ? p.status === 'released' : ['paid', 'released'].includes(p.status));
  const month = list.filter((p) => {
    const d = new Date(paymentDate(p));
    return counted(p) && d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
  });
  const monthCents = month.reduce((s, p) => s + p.amount_cents + (editorView ? 0 : p.fee_cents), 0);
  const held = list.filter((p) => p.status === 'paid');
  const heldCents = held.reduce((s, p) => s + p.amount_cents, 0);

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <StatusBar style="light" />
      <PageTop title="Payments and earnings" sub={editorView ? 'Paid when the creator approves' : 'Held until you approve the final'} />
      <ScrollView contentContainerStyle={[styles.pad, { paddingBottom: 40 + insets.bottom }]}>
        <View style={[styles.card, { padding: 16, marginTop: 4 }]}>
          <Text style={styles.meta}>This month</Text>
          <Text style={styles.big}>{rows === null ? '…' : centsUsd(monthCents)}</Text>
          <Text style={styles.meta}>
            {rows === null
              ? 'Loading…'
              : !held.length
                ? 'Nothing held right now'
                : editorView
                  ? `${centsUsd(heldCents)} on its way · ${held.length} project${held.length === 1 ? '' : 's'} waiting on approval`
                  : `${centsUsd(heldCents)} held until you approve · ${held.length} project${held.length === 1 ? '' : 's'}`}
          </Text>
        </View>

        {editorView && on && <GetPaid />}

        {rows === null ? (
          <ActivityIndicator color={Color.violet} style={{ marginTop: 30 }} />
        ) : error && !list.length ? (
          <InlineError text="Couldn’t load payments" onRetry={reload} style={{ marginTop: 18 }} />
        ) : !list.length ? (
          <Text style={styles.empty}>No payments yet · money you {editorView ? 'earn' : 'pay'} shows up here</Text>
        ) : (
          <>
            <Text style={styles.sec}>HISTORY</Text>
            <View style={styles.card}>
              {list.map((x, i) => (
                <Pressable key={x.id} accessibilityRole="button" onPress={() => router.push({ pathname: '/payment/[id]', params: { id: x.id } })} style={({ pressed }) => [styles.row, i > 0 && styles.rowLine, pressed && styles.rowPressed]}>
                  <Avatar k={(editorView ? x.user_id : x.editor_id) ?? 'X'} size={32} />
                  <View style={styles.flex}>
                    <Text style={styles.rowTitle} numberOfLines={1}>
                      {x.project_name || 'Project'}
                    </Text>
                    <Text style={styles.meta} numberOfLines={1}>
                      {statusLabel(x, editorView)} · {shortDate(paymentDate(x))}
                    </Text>
                  </View>
                  <Text style={styles.mono}>{centsUsd(x.amount_cents + (editorView ? 0 : x.fee_cents))}</Text>
                  <Icon name="chev" size={16} />
                </Pressable>
              ))}
            </View>
          </>
        )}

        {on && (
          <Text style={[styles.meta, { marginTop: 14 }]}>
            {editorView
              ? `You get the full price. Duoreels sends it when the creator approves the final, or ${AUTO_RELEASE_DAYS} days after your last version if they don’t reply.`
              : `Pay with card, Apple Pay or Google Pay. Duoreels holds it and sends it to the editor when you approve the final, or ${AUTO_RELEASE_DAYS} days after the last version if you don’t reply. Service fee ${DUOREELS_FEE_PCT}%.`}
          </Text>
        )}
      </ScrollView>
    </View>
  );
}

/** Editor: Stripe payouts — set up, balance, payouts to the bank. */
function GetPaid() {
  const { toast } = useOverlay();
  const { status, fail, reload } = usePayoutStatus(true);
  const [busy, setBusy] = useState(false);
  const acct = status?.account;

  async function setup(mode?: 'dashboard') {
    setBusy(true);
    const r = await openPayoutSetup(mode);
    setBusy(false);
    if (!r.ok) toast(PAY_FAIL_TEXT[r.fail], undefined, false);
    reload();
  }

  let title = 'Set up payouts';
  let sub = 'With Stripe · about 5 minutes';
  if (status === null && !fail) {
    title = 'Checking payouts…';
    sub = 'One moment';
  } else if (fail && !status) {
    title = 'Payouts didn’t load';
    sub = 'Tap to try again';
  } else if (acct && !acct.ready) {
    title = 'Finish setting up payouts';
    sub = acct.details_submitted ? 'Stripe is checking your details' : 'A few details left in Stripe';
  } else if (acct?.ready) {
    title = status?.balance ? `${centsUsd(status.balance.available)} ready · ${centsUsd(status.balance.pending)} on the way` : 'Payouts on';
    sub = 'Bank and payouts in Stripe';
  }

  return (
    <>
      <Text style={styles.sec}>GET PAID</Text>
      <Pressable
        accessibilityRole="button"
        disabled={busy || (status === null && !fail)}
        onPress={() => (fail && !status ? reload() : setup(acct?.ready ? 'dashboard' : undefined))}
        style={({ pressed }) => [styles.card, styles.row, pressed && styles.rowPressed]}>
        <Icon name="money" size={22} />
        <View style={styles.flex}>
          <Text style={styles.rowTitle}>{title}</Text>
          <Text style={styles.meta}>{sub}</Text>
        </View>
        {busy ? <ActivityIndicator color={Color.violet} /> : <Icon name="chev" size={18} />}
      </Pressable>
      {!!status?.payouts?.length && (
        <View style={[styles.card, { marginTop: 10 }]}>
          {status.payouts.slice(0, 6).map((p, i) => (
            <View key={p.id} style={[styles.row, i > 0 && styles.rowLine]}>
              <View style={styles.flex}>
                <Text style={styles.rowTitle}>To your bank</Text>
                <Text style={styles.meta}>
                  {p.status === 'paid' ? 'Arrived' : p.status === 'failed' ? 'Didn’t go through' : 'On the way'} · {shortDate(new Date(p.arrival_date * 1000).toISOString())}
                </Text>
              </View>
              <Text style={styles.mono}>{centsUsd(p.amount)}</Text>
            </View>
          ))}
        </View>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Color.black },
  pad: { paddingHorizontal: Space.screenEdge },
  flex: { flex: 1, minWidth: 0 },
  card: { borderRadius: 12, backgroundColor: Color.surface, overflow: 'hidden' },
  big: { fontFamily: Font.display, fontSize: 44, lineHeight: 48, paddingTop: 4, color: Color.white, marginVertical: 2 },
  meta: { fontFamily: Font.regular, fontSize: 14, lineHeight: 20, color: Color.meta },
  empty: { fontFamily: Font.regular, fontSize: 14, lineHeight: 20, color: Color.meta, textAlign: 'center', paddingVertical: 30, paddingHorizontal: 10 },
  mono: { fontFamily: Font.mono, fontSize: 14, lineHeight: 20, color: Color.white },
  sec: { fontFamily: Font.semibold, fontSize: 14, lineHeight: 20, letterSpacing: 1.4, color: Color.meta, marginTop: 22, marginBottom: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 },
  rowLine: { borderTopWidth: 1, borderTopColor: '#2A2A2E' },
  rowPressed: { backgroundColor: '#26262A' },
  rowTitle: { fontFamily: Font.semibold, fontSize: 15, lineHeight: 20, color: Color.white },
});
