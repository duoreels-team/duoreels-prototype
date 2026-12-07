/**
 * Editor plans sheet (prototype edPlansSheet / edPickPlan / edBuy, 2edde01): Editor VIP,
 * Editor SVIP, Top for 7 days as radio options (ON tag on what you have), one main button.
 * Paid on Stripe (lib/payments buy: ed_vip / ed_svip monthly, ed_top once) while payments are
 * switched on; the plan only changes when Stripe's webhook says so (023). Off: plans are shown
 * with their prices, nothing to buy.
 */
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { BigButton, Tag } from '@/components/brand/bits';
import { Icon, VipIcon } from '@/components/brand/icons';
import { edStyles } from '@/components/editor/ed-bits';
import { Color, Font, themed } from '@/constants/brand';
import { EDPL, loadEd, useEd } from '@/lib/ed-state';
import { buy, openBillingPortal, PAY_FAIL_TEXT, usePaymentsEnabled } from '@/lib/payments';
import { useOverlay } from '@/providers/overlay-provider';

export type EdPick = (typeof EDPL)[number][0];

export function EdPlansSheet({ pick = 'vip' }: { pick?: EdPick }) {
  const ed = useEd();
  const { closeSheet, toast } = useOverlay();
  const [k, setK] = useState<EdPick>(pick);
  const [busy, setBusy] = useState(false);
  const payOn = usePaymentsEnabled();

  const mine = k !== 'week' && ed.plan === k;
  const label = k === 'week' ? 'Boost for $9.99' : mine ? 'Manage plan' : ed.plan !== 'free' ? `Switch to ${k === 'vip' ? 'VIP' : 'SVIP'}` : 'Try 7 days free';

  async function pay() {
    const name = EDPL.find((p) => p[0] === k)?.[1] ?? '';
    setBusy(true);
    const r = mine ? await openBillingPortal() : await buy(k === 'week' ? 'ed_top' : k === 'vip' ? 'ed_vip' : 'ed_svip');
    setBusy(false);
    if (!r.ok) {
      toast(PAY_FAIL_TEXT[r.fail], undefined, false);
      return;
    }
    closeSheet();
    if (!mine && (r.result === 'plan' || r.result === 'credits')) toast(`${name} · a moment while it switches on`);
    for (const ms of [2500, 8000]) setTimeout(() => loadEd(true), ms);
  }

  return (
    <View>
      <View style={styles.head}>
        <VipIcon tier="svip" size={32} />
        <Text style={[edStyles.t20, styles.flex]}>Get seen by more creators</Text>
      </View>
      <Text style={[edStyles.meta, { marginBottom: 6 }]}>Free plan: 10% fee on new clients. Clients you bring yourself: 0%.</Text>
      {EDPL.map(([id, n, pr, d]) => {
        const sel = k === id;
        const on = ed.plan === id || (id === 'week' && ed.top);
        return (
          <Pressable key={id} accessibilityRole="radio" accessibilityState={{ checked: sel }} accessibilityLabel={n} onPress={() => setK(id)} style={[styles.opt, sel && styles.optOn]}>
            <View style={[styles.rad, sel && styles.radOn]}>{sel && <Icon name="check" size={13} strokeWidth={2.6} color={Color.black} />}</View>
            <View style={styles.flex}>
              <View style={styles.optTop}>
                <Text style={[edStyles.lab, { fontSize: 16 }]}>{n}</Text>
                {on && <Tag label="On" tone="grey" height={20} />}
                <Text style={styles.pr}>{pr}</Text>
              </View>
              <Text style={[edStyles.meta, { marginTop: 3 }]}>{d}</Text>
            </View>
          </Pressable>
        );
      })}
      {payOn && <BigButton label={label} loading={busy} onPress={pay} style={{ marginTop: 16 }} />}
      <Pressable accessibilityRole="button" onPress={closeSheet} hitSlop={8} style={styles.notNow}>
        <Text style={edStyles.meta}>Not now</Text>
      </Pressable>
    </View>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    head: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 4, marginBottom: 6 },
    flex: { flex: 1, minWidth: 0 },
    opt: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, padding: 14, borderRadius: 14, backgroundColor: Color.control, borderWidth: 1.5, borderColor: 'transparent', marginTop: 8 },
    optOn: { borderColor: Color.white, backgroundColor: '#303036' },
    rad: { width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, borderColor: '#5A5A62', marginTop: 1, alignItems: 'center', justifyContent: 'center' },
    radOn: { backgroundColor: Color.white, borderColor: Color.white },
    optTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    pr: { marginLeft: 'auto', fontFamily: Font.display, fontSize: 20, lineHeight: 24, paddingTop: 2, color: Color.white },
    notNow: { alignSelf: 'center', marginTop: 12, padding: 6 },
  }),
);
