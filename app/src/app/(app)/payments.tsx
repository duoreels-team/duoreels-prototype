/**
 * Payments and earnings (prototype V.payments), from your real projects:
 * this month, waiting on approval, history (tap → receipt), Pay with.
 * Editor view (2edde01): the creator's avatar on history, Get paid to (bank sheet) and
 * the editor fee line instead of Pay with.
 */
import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Avatar } from '@/components/brand/bits';
import { Icon } from '@/components/brand/icons';
import { PageTop } from '@/components/brand/top-bar';
import { edStyles, List, Row } from '@/components/editor/ed-bits';
import { Color, Font, Space } from '@/constants/brand';
import { edFee, useEd } from '@/lib/ed-state';
import { moneySummary, usd } from '@/lib/me';
import { shortDate } from '@/lib/review';
import { creatorKey, isDemoMe } from '@/lib/people';
import { useAuth } from '@/providers/auth-provider';
import { useOverlay } from '@/providers/overlay-provider';
import { useProjects } from '@/providers/projects-provider';
import { useViewRole } from '@/providers/view-role';

export default function PaymentsScreen() {
  const insets = useSafeAreaInsets();
  const { projects } = useProjects();
  const m = moneySummary(projects);
  // New account: nothing paid or waiting yet (prototype S.fresh payments).
  const fresh = m.list.length === 0 && m.waitingCount === 0;
  const split = projects.find((p) => p.price && !p.is_sample)?.upfront_percent ?? 50;
  const editorView = useViewRole().role === 'editor';
  const ed = useEd();
  const { profile } = useAuth();
  const { openSheet, closeSheet } = useOverlay();
  // Editor view: "after Gaby approves" — the creator, never me (020). Demo plays both sides.
  const creator = isDemoMe() ? profile?.name || 'the creator' : 'the creator';

  /* prototype edBank */
  function bankSheet() {
    openSheet(
      <View>
        <Text style={[edStyles.t20, { marginTop: 4, marginBottom: 12 }]}>Get paid to</Text>
        <List inSheet>
          <Row first icon="money" title="Bank account ·· 4821" sub="Default · 2 days" right={<Icon name="check" size={18} />} chevron={false} onPress={closeSheet} />
          <Row icon="money" title="PayPal" sub="Same day · 1% fee" chevron={false} onPress={closeSheet} />
        </List>
        <View style={{ height: 12 }} />
      </View>,
    );
  }

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <StatusBar style="light" />
      <PageTop title="Payments and earnings" sub={editorView ? 'Paid per round' : split === 50 ? 'Half up front, half on approval' : `${split}% up front, ${100 - split}% on approval`} />
      <ScrollView contentContainerStyle={[styles.pad, { paddingBottom: 40 + insets.bottom }]}>
        <View style={[styles.card, { padding: 16, marginTop: 4 }]}>
          <Text style={styles.meta}>This month</Text>
          <Text style={styles.big}>{usd(m.paidThisMonth)}</Text>
          <Text style={styles.meta}>
            {fresh
              ? 'Nothing yet'
              : editorView
              ? `${usd(m.waitingAmount)} on its way · ${m.waitingCount} project${m.waitingCount === 1 ? '' : 's'} waiting on approval`
              : `${usd(m.waitingAmount)} waiting on your approval · ${m.waitingCount} project${m.waitingCount === 1 ? '' : 's'}`}
          </Text>
        </View>

        {fresh && <Text style={styles.empty}>No payments yet · money you {editorView ? 'earn' : 'pay'} shows up here</Text>}
        {!fresh && <Text style={styles.sec}>HISTORY</Text>}
        {!fresh && <View style={styles.card}>
          {m.list.map((x, i) => (
            <Pressable key={x.id} accessibilityRole="button" onPress={() => router.push({ pathname: '/payment/[id]', params: { id: x.id } })} style={({ pressed }) => [styles.row, i > 0 && styles.rowLine, pressed && styles.rowPressed]}>
              <Avatar k={editorView ? creatorKey(x.project) : x.editorKey} size={32} />
              <View style={styles.flex}>
                <Text style={styles.rowTitle} numberOfLines={1}>
                  {x.project.name}
                </Text>
                <Text style={styles.meta}>
                  {x.label} · {shortDate(x.date)}
                </Text>
              </View>
              <Text style={styles.mono}>{usd(x.amount)}</Text>
              <Icon name="chev" size={16} />
            </Pressable>
          ))}
        </View>}

        {editorView ? (
          <>
            <Text style={styles.sec}>GET PAID TO</Text>
            <Pressable accessibilityRole="button" onPress={bankSheet} style={({ pressed }) => [styles.card, styles.row, pressed && styles.rowPressed]}>
              <Icon name="money" size={22} />
              <View style={styles.flex}>
                <Text style={styles.rowTitle}>Bank account ·· 4821</Text>
                <Text style={styles.meta}>Arrives 2 days after {creator} approves</Text>
              </View>
              <Icon name="chev" size={18} />
            </Pressable>
            <Text style={[styles.meta, { marginTop: 14 }]}>Paid per round, the moment it is approved. Fee on new clients from the marketplace: {edFee(ed)}%. Clients you bring: 0%.</Text>
          </>
        ) : (
          <>
        <Text style={styles.sec}>PAY WITH</Text>
        <Pressable accessibilityRole="button" onPress={() => router.push('/pay-with')} style={({ pressed }) => [styles.card, styles.row, pressed && styles.rowPressed]}>
          <Icon name="money" size={22} />
          <View style={styles.flex}>
            <Text style={styles.rowTitle}>Apple Pay</Text>
            <Text style={styles.meta}>Default</Text>
          </View>
          <Icon name="chev" size={18} />
        </Pressable>
        <Text style={[styles.meta, { marginTop: 14 }]}>Duoreels holds the money and releases it the moment a round is approved. Service fee 5%.</Text>
          </>
        )}
      </ScrollView>
    </View>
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
