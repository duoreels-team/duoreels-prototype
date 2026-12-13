/**
 * Editor view · Marketplace (prototype edMarket, 2edde01): you, open for work, how many
 * creators saw you this week (big number + 7-day bars), invites / saved you / rank,
 * "Add N reels to finish your page", Get seen more (Editor VIP card, Top for 7 days,
 * Who viewed you, Invite editor friends). Plans are a no-charge demo (ed-state).
 */
import * as Clipboard from 'expo-clipboard';
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Pressable, ScrollView, Share, StyleSheet, Text, View } from 'react-native';
import Animated, { Easing, Keyframe, useSharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Avatar, AvatarStack, BigButton, Section, VipPill } from '@/components/brand/bits';
import { Icon, VipIcon } from '@/components/brand/icons';
import { MAST, Masthead } from '@/components/brand/masthead';
import { StripeHeader } from '@/components/brand/stripe-header';
import { edStyles, LinkBox, List, Row } from '@/components/editor/ed-bits';
import { EdPlansSheet, type EdPick } from '@/components/editor/ed-plans';
import { Color, cssAngle, Font, Space, themed } from '@/constants/brand';
import { openEdChat } from '@/lib/ed-inbox';
import { useIsDemo } from '@/lib/account';
import { edPct, useEd } from '@/lib/ed-state';
import { seenWhen, useEditorStats } from '@/lib/editor-stats';
import { useAuth } from '@/providers/auth-provider';
import { SITE } from '@/lib/share-app';
import { useOverlay } from '@/providers/overlay-provider';

const slide = new Keyframe({
  0: { opacity: 0, transform: [{ translateX: -44 }, { translateY: 20 }] },
  100: { opacity: 1, transform: [{ translateX: 0 }, { translateY: 0 }], easing: Easing.bezier(0.2, 0.8, 0.2, 1) },
}).duration(550);

/** CSS color-mix(in srgb, a p, b): a share p of colour a over b (both #RRGGBB). */
export function mixHex(a: string, b: string, p: number) {
  const ch = (h: string, i: number) => parseInt(h.slice(1 + i * 2, 3 + i * 2), 16);
  const out = [0, 1, 2].map((i) => Math.round(ch(a, i) * p + ch(b, i) * (1 - p)).toString(16).padStart(2, '0'));
  return `#${out.join('')}`;
}

/** .vipcard background: 150deg, Surface until 45 %, then Surface with 24 % accent. */
export function VipGradient() {
  const g = cssAngle(150);
  return <LinearGradient colors={[Color.surface, mixHex(Color.violet, Color.surface, 0.24)]} locations={[0.45, 1]} start={g.start} end={g.end} style={StyleSheet.absoluteFill} />;
}

const VIEWERS: [k: string, name: string, detail: string, when: string][] = [
  ['M', 'Maya Chen', 'Vlog · hired you 4×', 'Today'],
  ['A', 'Ava Brooks', 'Café and food · asked about you', 'Today'],
  ['R', 'Rina Sato', 'Product · saved you', 'Mon'],
];

const SPARK_H = 64 - 6; // .edhero.big .spark7: 64 high, 6 padding at the bottom

/** "Invite your clients" (prototype edInviteClients): link, copy, Share link. Also opened from the editor's first steps on Home. */
export function InviteClientsSheet() {
  const { closeSheet, toast } = useOverlay();
  async function copy() {
    await Clipboard.setStringAsync(SITE);
    toast('Link copied');
  }
  return (
    <View>
      <Text style={[edStyles.t20, { marginTop: 4, marginBottom: 4 }]}>Invite your clients</Text>
      <Text style={[edStyles.meta, { fontSize: 15, lineHeight: 21, marginBottom: 14 }]}>Creators who join from your link work with you on Duoreels with no fee, ever.</Text>
      <LinkBox text="duoreels.app" onCopy={copy} />
      <BigButton
        label="Share link"
        onPress={() => {
          closeSheet();
          Share.share({ message: `Let's work on Duoreels: leave notes right on the second of the video, I fix them. Get the app: ${SITE}` }).catch(() => toast("Couldn't open sharing", undefined, false));
        }}
        style={{ marginTop: 14 }}
      />
    </View>
  );
}

export function EdMarket() {
  const insets = useSafeAreaInsets();
  const glass = useSharedValue(0);
  const ed = useEd();
  const demo = useIsDemo();
  const { profile } = useAuth();
  const { openSheet, closeSheet, toast } = useOverlay();

  // The demo account sees the prototype's sample numbers; everyone else their real ones (019).
  const stats = useEditorStats(!demo);
  const vip = ed.plan !== 'free';
  const n = demo ? (ed.top ? 71 : 46) : stats.week;
  const bars = demo ? [18, 22, 25, 24, 30, 34, n] : stats.bars;
  const barMax = Math.max(1, ...bars);
  const rank = demo ? (ed.plan === 'svip' || ed.top ? 1 : 14) : null;
  const viewers: [k: string, name: string, detail: string, when: string][] = demo
    ? VIEWERS
    : stats.viewers.map((v) => [v.id, v.name || 'Creator', v.saved ? 'Saved you' : 'Viewed your page', seenWhen(v.at)]);
  const left = 6 - ed.reels.length;
  const pct = edPct(ed);

  const plans = (pick: EdPick) => openSheet(<EdPlansSheet pick={pick} />);

  function viewed() {
    if (!vip) return plans('vip');
    openSheet(
      <View>
        <Text style={[edStyles.t20, { marginTop: 4, marginBottom: 4 }]}>Who viewed you</Text>
        <Text style={[edStyles.meta, { marginBottom: 12 }]}>This week · {n} creators</Text>
        {viewers.length === 0 && <Text style={[edStyles.meta, { marginBottom: 12 }]}>No one yet · finish your page to show up in Find editors.</Text>}
        <List inSheet>
          {viewers.map(([k, name, d, t], i) => (
            <Row
              key={k}
              first={i === 0}
              left={<Avatar k={k} size={36} />}
              title={name}
              sub={d}
              right={<Text style={edStyles.meta}>{t}</Text>}
              chevron={false}
              onPress={() => {
                closeSheet();
                // Real creators: you can write to the ones who saved you (019).
                if (demo) openEdChat(k);
                else if (d === 'Saved you') router.push(`/thread/${k}`);
                else toast(`${name} viewed your page · you can write once they save you`, undefined, false);
              }}
            />
          ))}
        </List>
        <View style={{ height: 12 }} />
      </View>,
    );
  }

  function rankSheet() {
    openSheet(
      <View>
        <Text style={[edStyles.t20, { marginTop: 4, marginBottom: 4 }]}>{rank ? `#${rank} in Vlog search` : 'Not ranked yet'}</Text>
        <Text style={[edStyles.meta, { fontSize: 15, lineHeight: 21, marginBottom: 14 }]}>You move up with finished projects, good reviews and fast replies. Editor SVIP and Top for 7 days put you first.</Text>
        <BigButton label="See ways to go first" onPress={() => plans('week')} />
      </View>,
    );
  }

  function inviteFriends() {
    async function copy() {
      await Clipboard.setStringAsync(SITE);
      toast('Link copied');
    }
    openSheet(
      <View>
        <Text style={[edStyles.t20, { marginTop: 4, marginBottom: 4 }]}>Invite editor friends</Text>
        <Text style={[edStyles.meta, { fontSize: 15, lineHeight: 21, marginBottom: 14 }]}>When they finish their first project, you both get a month of Editor VIP.</Text>
        <LinkBox text="duoreels.app" onCopy={copy} />
        <BigButton
          label="Share link"
          onPress={() => {
            closeSheet();
            Share.share({ message: `Join me on Duoreels, the app where creators leave notes right on the video: ${SITE}` }).catch(() => toast("Couldn't open sharing", undefined, false));
          }}
          style={{ marginTop: 14 }}
        />
        {demo && <Text style={[edStyles.meta, { textAlign: 'center', marginTop: 12 }]}>2 friends joined · 1 month earned</Text>}
      </View>,
    );
  }

  function inviteClients() {
    openSheet(<InviteClientsSheet />);
  }

  const kpis: [string, string, () => void][] = [
    [demo ? '2' : String(stats.invites), 'invites', () => router.push('/mkinbox')],
    [demo ? '5' : String(stats.saved), 'saved you', viewed],
    [rank ? `#${rank}` : '–', 'in Vlog search', rankSheet],
  ];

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
        <StripeHeader />
        <View style={styles.pad}>
          {/* .mkme */}
          <Animated.View entering={slide} style={styles.mkme}>
            <Pressable accessibilityRole="button" accessibilityLabel="Edit my page" onPress={() => router.push('/ed-page')} style={({ pressed }) => [styles.who, pressed && { opacity: 0.6 }]}>
              <Avatar k={demo ? 'L' : 'M'} size={28} />
              <Text style={styles.whoName}>{demo ? 'Leo Park' : profile?.name || 'You'}</Text>
              <View style={[styles.odot, !ed.open && styles.odotOff]} />
              <Text style={edStyles.meta} numberOfLines={1}>
                {ed.open ? 'Open for work' : 'Paused'}
              </Text>
            </Pressable>
            <Pressable accessibilityRole="button" onPress={() => router.push('/ed-page')} hitSlop={8} style={({ pressed }) => [styles.mlink, pressed && { opacity: 0.6 }]}>
              <Text style={styles.mlinkText}>Edit page</Text>
              <Icon name="chev" size={16} color={Color.violet} />
            </Pressable>
          </Animated.View>

          {/* .edhero.big */}
          <Pressable accessibilityRole="button" accessibilityLabel={`${n} creators saw you this week`} onPress={viewed} style={({ pressed }) => [styles.hero, pressed && { opacity: 0.8 }]}>
            <View style={styles.flex}>
              <Text style={styles.num}>{n}</Text>
              <Text style={edStyles.t17}>creators saw you this week</Text>
              <Text style={edStyles.meta}>
                {demo ? `Up ${n - 34} from last week` : n ? 'Last 7 days' : ed.open ? 'No visits yet this week' : 'Finish your page to show up'}
                {ed.top ? ' · top for 7 days' : ''}
              </Text>
            </View>
            <View style={styles.spark}>
              {bars.map((h, i) => (
                <View key={i} style={[styles.bar, { height: h ? Math.max(2, Math.round((h / barMax) * SPARK_H)) : 2, opacity: i === bars.length - 1 ? 1 : 0.35 }]} />
              ))}
            </View>
          </Pressable>

          {/* .kpis */}
          <View style={styles.kpis}>
            {kpis.map(([v, l, onPress], i) => (
              <Pressable key={l} accessibilityRole="button" accessibilityLabel={`${v} ${l}`} onPress={onPress} style={({ pressed }) => [styles.kpi, i > 0 && styles.kpiLine, pressed && { opacity: 0.6 }]}>
                <Text style={styles.kpiNum}>{v}</Text>
                <Text style={styles.kpiLab} numberOfLines={1}>
                  {l}
                </Text>
              </Pressable>
            ))}
          </View>

          {/* .pagebar */}
          {left > 0 && (
            <Pressable accessibilityRole="button" onPress={() => router.push('/ed-page')} style={({ pressed }) => [styles.pagebar, pressed && { opacity: 0.6 }]}>
              <View style={styles.pt}>
                <Text style={styles.ptText}>
                  Add {left} reel{left > 1 ? 's' : ''} to finish your page
                </Text>
                <View style={styles.ptRight}>
                  <Text style={[styles.ptText, { color: Color.meta }]}>{pct}%</Text>
                  <Icon name="chev" size={14} color={Color.meta} />
                </View>
              </View>
              <View style={styles.prog}>
                <View style={[styles.progFill, { width: `${pct}%` }]} />
              </View>
            </Pressable>
          )}

          <Section title="Get seen more" style={{ marginTop: 30 }} />

          {/* .vipcard */}
          {vip ? (
            <Pressable accessibilityRole="button" accessibilityLabel="Plan" onPress={() => plans(ed.plan === 'svip' ? 'svip' : 'vip')} style={({ pressed }) => [styles.vipcard, pressed && { opacity: 0.85 }]}>
              <VipGradient />
              <View style={styles.vh}>
                <VipIcon tier={ed.plan === 'svip' ? 'svip' : 'vip'} size={30} />
                <Text style={styles.vhTitle}>EDITOR {ed.plan.toUpperCase()}</Text>
                <View style={styles.mlink}>
                  <Text style={styles.mlinkText}>Plan</Text>
                  <Icon name="chev" size={16} color={Color.violet} />
                </View>
              </View>
              <Text style={[edStyles.meta, { marginTop: 10 }]}>{demo ? 'Renews 12.30 · ' : ''}fee {ed.plan === 'svip' ? 3 : 5}% on new clients · you can see who viewed you</Text>
            </Pressable>
          ) : (
            <View style={styles.vipcard}>
              <VipGradient />
              <View style={styles.vh}>
                <VipIcon tier="vip" size={30} />
                <Text style={styles.vhTitle}>EDITOR VIP</Text>
                <Text style={edStyles.meta}>from $29 / mo</Text>
              </View>
              {['Fee on new clients 10% → 5%', 'See which creators viewed you', 'AI to-do list from every note'].map((t) => (
                <View key={t} style={styles.bul}>
                  <Icon name="check" size={16} strokeWidth={2.2} color={Color.violet} />
                  <Text style={styles.bulText}>{t}</Text>
                </View>
              ))}
              <BigButton label="See plans" onPress={() => plans('vip')} style={{ marginTop: 16 }} />
            </View>
          )}

          <List style={{ marginTop: 12 }}>
            <Row first icon="bolt" title={`Top for 7 days${ed.top ? ' · on' : ''}`} sub="Show first when a brief matches you · $9.99" onPress={() => plans('week')} />
            <Row
              left={
                <View>
                  {demo ? <AvatarStack keys={['M', 'A', 'R']} size={24} /> : <Icon name="user" size={22} />}
                  {!vip && <BlurView intensity={18} tint="dark" style={[StyleSheet.absoluteFill, { borderRadius: 14, overflow: 'hidden' }]} />}
                </View>
              }
              title="Who viewed you"
              sub={vip ? (demo ? `Maya, Ava and ${n - 2} more` : 'No one yet') : 'With Editor VIP'}
              right={vip ? undefined : <VipPill tier="vip" />}
              chevron={vip}
              onPress={viewed}
            />
            <Row icon="people" title="Invite editor friends" sub="You both get a month of Editor VIP" onPress={inviteFriends} />
            <Row icon="mail" title="Invite your clients" sub="Creators you bring pay no fee · 0%" onPress={inviteClients} />
          </List>

          <Text style={[edStyles.meta, { marginTop: 14, marginHorizontal: 2 }]}>Fee only on clients who find you here. Clients you invite: 0%.</Text>
        </View>
      </ScrollView>
      <Masthead title="Marketplace" glass={glass} />
    </View>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: Color.black },
    pad: { paddingHorizontal: Space.screenEdge },
    flex: { flex: 1, minWidth: 0 },
    mkme: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
    who: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1, minWidth: 0, minHeight: 44 },
    whoName: { fontFamily: Font.semibold, fontSize: 15, lineHeight: 20, color: Color.white },
    odot: { width: 8, height: 8, borderRadius: 4, backgroundColor: Color.violet },
    odotOff: { backgroundColor: '#5A5A62' },
    mlink: { flexDirection: 'row', alignItems: 'center', gap: 2 },
    mlinkText: { fontFamily: Font.semibold, fontSize: 14, lineHeight: 18, color: Color.violet },
    hero: { flexDirection: 'row', alignItems: 'flex-end', gap: 16, marginTop: 18 },
    // 104 pt Big Shoulders (prototype line-height .86); RN needs lineHeight ≥ size or the top is cut.
    num: { fontFamily: Font.display, fontSize: 104, lineHeight: 104, paddingTop: 6, marginTop: -4, marginBottom: -2, letterSpacing: -1, color: Color.white },
    spark: { flexDirection: 'row', alignItems: 'flex-end', gap: 5, height: 64, paddingBottom: 6 },
    bar: { width: 9, borderRadius: 2, backgroundColor: Color.violet },
    kpis: { flexDirection: 'row', marginTop: 20, paddingTop: 14, borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.09)' },
    kpi: { flex: 1, minWidth: 0, gap: 4 },
    kpiLine: { paddingLeft: 14, borderLeftWidth: 1, borderLeftColor: 'rgba(255,255,255,0.09)' },
    kpiNum: { fontFamily: Font.display, fontSize: 30, lineHeight: 32, paddingTop: 2, color: Color.white },
    kpiLab: { fontFamily: Font.semibold, fontSize: 13, lineHeight: 16, color: Color.meta },
    pagebar: { marginTop: 22 },
    pt: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
    ptText: { fontFamily: Font.semibold, fontSize: 14, lineHeight: 18, color: Color.text2 },
    ptRight: { flexDirection: 'row', alignItems: 'center', gap: 2 },
    prog: { height: 4, borderRadius: 3, backgroundColor: Color.control, overflow: 'hidden', marginTop: 8 },
    progFill: { height: 4, borderRadius: 3, backgroundColor: Color.violet },
    vipcard: { padding: 16, borderRadius: 16, overflow: 'hidden', backgroundColor: Color.surface },
    vh: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    vhTitle: { flex: 1, fontFamily: Font.display, fontSize: 24, lineHeight: 28, paddingTop: 2, letterSpacing: 0.72, color: Color.white },
    bul: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 10 },
    bulText: { flex: 1, fontFamily: Font.medium, fontSize: 15, lineHeight: 20, color: '#E4E4EA' },
  }),
);
