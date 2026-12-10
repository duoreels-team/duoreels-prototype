/**
 * Editor view · Me (prototype edMe, 2edde01): same layout as the creator Me — photo with
 * a pencil badge, "Leo" + Switch account, Editor · Los Angeles — then the editor plan card
 * (plan, page done, fee on new clients), Payouts, Get paid (Stripe payouts, while payments are
 * switched on), My page, Packages, Work on a computer,
 * Notifications, Sign out, then Download my data and the red Delete account. Switch account / sign out / notifications come from Me.
 */
import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, { Easing, Keyframe, useSharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Avatar, Chip, Toggle } from '@/components/brand/bits';
import { shareDuoreels } from '@/lib/share-app';
import { PasswordSheet } from '@/components/account/password-sheet';
import { Icon, VipIcon } from '@/components/brand/icons';
import { MAST, Masthead } from '@/components/brand/masthead';
import { StripeHeader } from '@/components/brand/stripe-header';
import { List, Row } from '@/components/editor/ed-bits';
import { EdPlansSheet } from '@/components/editor/ed-plans';
import { AccountRows } from '@/components/me/account-sheets';
import { WebSheet } from '@/components/editor/web-sheet';
import { Color, Font, Space, themed } from '@/constants/brand';
import { useIsDemo } from '@/lib/account';
import { edFee, edPct, useEd } from '@/lib/ed-state';
import { usd } from '@/lib/me';
import { centsUsd, openPayoutSetup, PAY_FAIL_TEXT, useMyPayments, usePaymentsEnabled, usePayoutReady } from '@/lib/payments';
import { myId } from '@/lib/people';
import { changeMyPhoto } from '@/lib/my-photo';
import { useAuth } from '@/providers/auth-provider';
import { useOverlay } from '@/providers/overlay-provider';

const slide = new Keyframe({
  0: { opacity: 0, transform: [{ translateX: -44 }, { translateY: 20 }] },
  100: { opacity: 1, transform: [{ translateX: 0 }, { translateY: 0 }], easing: Easing.bezier(0.2, 0.8, 0.2, 1) },
}).duration(550);

export function EdMe({ onSwitchAccount, onSignOut, notifyOn, onNotify }: { onSwitchAccount: () => void; onSignOut: () => void; notifyOn: boolean; onNotify: (on: boolean) => void }) {
  const insets = useSafeAreaInsets();
  const glass = useSharedValue(0);
  const ed = useEd();
  const demo = useIsDemo();
  const { session, profile, reloadProfile } = useAuth();
  const payOn = usePaymentsEnabled();
  const ready = usePayoutReady();
  const [settingUp, setSettingUp] = useState(false);
  const { rows } = useMyPayments();
  const earned = (rows ?? []).filter((p) => p.editor_id === myId());
  const sentCents = earned.filter((p) => p.status === 'released').reduce((s, p) => s + p.amount_cents, 0);
  const heldCents = earned.filter((p) => p.status === 'paid').reduce((s, p) => s + p.amount_cents, 0);
  const { openSheet, closeSheet, toast } = useOverlay();
  const first = demo ? 'Leo' : (profile?.name ?? '').split(' ')[0] || 'You';
  const city = demo ? 'Los Angeles' : profile?.city;
  const vip = ed.plan !== 'free';
  const pct = edPct(ed);

  return (
    <View style={styles.screen}>
      <StatusBar style="light" />
      <ScrollView
        contentContainerStyle={{ paddingTop: insets.top + MAST, paddingBottom: 110 }}
        scrollEventThrottle={16}
        onScroll={(e) => {
          const on = e.nativeEvent.contentOffset.y > 6 ? 1 : 0;
          if (glass.get() !== on) glass.set(on);
        }}>
        <StripeHeader soft />
        <View style={styles.pad}>
          <Animated.View entering={slide} style={styles.head}>
            {/* Your own photo; the demo account's sample editor (Leo) only confirms. */}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Change photo"
              onPress={() => (demo || !session ? toast('Photo updated') : changeMyPhoto(session.user.id, reloadProfile, (msg) => toast(msg, undefined, false), 'library', 'editor_avatar_url'))}
              hitSlop={6}
              style={({ pressed }) => [pressed && { opacity: 0.6 }]}>
              <Avatar k={demo ? 'L' : 'M'} size={64} />
              <View style={styles.pencil}>
                <Icon name="pen" size={13} strokeWidth={1.9} />
              </View>
            </Pressable>
            <View style={styles.flex}>
              <View style={styles.nameRow}>
                <Text style={styles.t28} numberOfLines={1}>
                  {first}
                </Text>
                <Chip label="Switch account" height={26} fontSize={13} onPress={onSwitchAccount} style={{ paddingHorizontal: 12 }} />
              </View>
              <Text style={styles.meta}>{city ? `Editor · ${city}` : 'Editor'}</Text>
            </View>
          </Animated.View>

          {/* .mecard */}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Plan"
            onPress={() => openSheet(<EdPlansSheet pick={ed.plan === 'svip' ? 'svip' : 'vip'} />)}
            style={({ pressed }) => [styles.mecard, pressed && { opacity: 0.7 }]}>
            <View style={styles.mtop}>
              {vip && <VipIcon tier={ed.plan === 'svip' ? 'svip' : 'vip'} size={34} />}
              <View style={styles.flex}>
                <Text style={styles.tier}>{vip ? `EDITOR ${ed.plan.toUpperCase()}` : 'FREE'}</Text>
                <Text style={styles.meta}>{vip ? (demo ? 'Renews 12.30' : 'Monthly plan') : 'Editor VIP from $29 / mo'}</Text>
              </View>
              <View style={styles.mlink}>
                <Text style={styles.mlinkText}>Plan</Text>
                <Icon name="chev" size={16} color={Color.violet} />
              </View>
            </View>
            <View style={styles.mrow}>
              <Text style={styles.meta}>My page</Text>
              <Text style={styles.meta}>
                <Text style={styles.mb}>{pct}%</Text> done
              </Text>
            </View>
            <View style={styles.bar}>
              <View style={[styles.barFill, { width: `${pct}%` }]} />
            </View>
            <View style={[styles.mrow, { marginTop: 12, marginBottom: 0 }]}>
              <Text style={styles.meta}>Fee on new clients</Text>
              <Text style={[styles.meta, styles.mb]}>{edFee(ed)}%</Text>
            </View>
          </Pressable>

          <List style={{ marginTop: 24 }}>
            <Row
              first
              title="Payouts and earnings"
              sub={demo ? '$37.50 on its way · arrives 12.1' : heldCents ? `${centsUsd(heldCents)} when approved` : 'No payouts yet'}
              right={<Text style={styles.money}>{demo ? '$412' : centsUsd(sentCents)}</Text>}
              onPress={() => router.push('/payments')}
            />
            {payOn && (
              <Row
                title="Get paid"
                sub={settingUp ? 'Opening Stripe…' : ready === undefined ? '…' : ready ? 'Payouts on · bank and payouts in Stripe' : ready === false ? 'Finish setting up payouts' : 'Set up payouts with Stripe · about 5 minutes'}
                onPress={async () => {
                  if (settingUp) return;
                  setSettingUp(true);
                  const r = await openPayoutSetup(ready ? 'dashboard' : undefined);
                  setSettingUp(false);
                  if (!r.ok) toast(PAY_FAIL_TEXT[r.fail], undefined, false);
                  else router.push('/payments');
                }}
              />
            )}
            <Row title="My page" sub={`${ed.open ? 'Open for work' : 'Paused'} · ${pct}% done`} onPress={() => router.push('/ed-page')} />
            <Row title="Packages and prices" sub={ed.pk.length ? ed.pk.map((x) => `${x[0]} ${usd(x[2])}`).join(' · ') : 'Add your first package'} onPress={() => router.push('/ed-page')} />
            <Row title="Work on a computer" sub="Projects on the web" onPress={() => openSheet(<WebSheet />)} />
            <Row title="Password" sub="Log in with email and password" onPress={() => openSheet(<PasswordSheet onDone={closeSheet} />)} />
            <Row title="Invite creators" sub="Share Duoreels with creators you work with" onPress={() => shareDuoreels('creator')} />
            <Row title="Notifications" sub="Notes, approvals, payouts" onPress={() => router.push('/notifications')} right={<Toggle label="Notifications" on={notifyOn} onChange={onNotify} />} />
          </List>

          <Pressable accessibilityRole="button" onPress={onSignOut} style={({ pressed }) => [styles.signOut, pressed && { opacity: 0.6 }]}>
            <Text style={styles.signOutText}>Sign out</Text>
          </Pressable>

          {/* Last on the page: your data, and deleting the account (Apple 5.1.1(v)). */}
          <AccountRows style={{ marginTop: 8 }} />
        </View>
      </ScrollView>
      <Masthead glass={glass} />
    </View>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: Color.black },
    pad: { paddingHorizontal: Space.screenEdge },
    flex: { flex: 1, minWidth: 0 },
    head: { flexDirection: 'row', gap: 14, alignItems: 'center' },
    pencil: { position: 'absolute', right: -2, bottom: -2, width: 26, height: 26, borderRadius: 13, backgroundColor: Color.control, borderWidth: 3, borderColor: Color.black, alignItems: 'center', justifyContent: 'center' },
    nameRow: { flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap' },
    t28: { fontFamily: Font.bold, fontSize: 28, lineHeight: 32, color: Color.white },
    meta: { fontFamily: Font.regular, fontSize: 14, lineHeight: 20, color: Color.meta },
    mecard: { marginTop: 22, padding: 16, borderRadius: 12, backgroundColor: Color.surface },
    mtop: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 16 },
    tier: { fontFamily: Font.display, fontSize: 24, lineHeight: 28, paddingTop: 2, letterSpacing: 0.7, color: Color.white },
    mlink: { flexDirection: 'row', alignItems: 'center', gap: 2 },
    mlinkText: { fontFamily: Font.semibold, fontSize: 14, lineHeight: 18, color: Color.violet },
    // .mrow also gets 12 px top/bottom padding from a later .mrow rule in the prototype
    mrow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, paddingVertical: 12 },
    mb: { fontFamily: Font.semibold, color: Color.white },
    bar: { height: 4, borderRadius: 4, backgroundColor: Color.control, overflow: 'hidden' },
    barFill: { height: 4, borderRadius: 4, backgroundColor: Color.violet },
    money: { fontFamily: Font.display, fontSize: 24, lineHeight: 28, paddingTop: 2, color: Color.white },
    signOut: { marginTop: 24, paddingVertical: 14 },
    signOutText: { fontFamily: Font.semibold, fontSize: 14, lineHeight: 20, color: Color.text2, textAlign: 'center' },
  }),
);
