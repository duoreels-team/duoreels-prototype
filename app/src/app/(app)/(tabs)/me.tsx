/**
 * Me (prototype V.me, 2c64f23): masthead without a title, photo with a pencil badge
 * (Profile photo sheet), name + "Switch account", role · city; one plan card (plan,
 * renew date, storage bar, AI credits); Payments, Brief templates, Notifications,
 * Saved editors; plain "Sign out"; then Privacy Policy, Terms of Service, Download my data and the red Delete account.
 */
import * as ImagePicker from 'expo-image-picker';
import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, { Easing, Keyframe, useSharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Avatar, Chip, Toggle } from '@/components/brand/bits';
import { shareDuoreels } from '@/lib/share-app';
import { AppOnlyPage } from '@/components/web/web-frame';
import { PasswordSheet } from '@/components/account/password-sheet';
import { Masthead, MAST } from '@/components/brand/masthead';
import { StripeHeader } from '@/components/brand/stripe-header';
import { EdMe } from '@/components/editor/ed-me';
import { AccountRows } from '@/components/me/account-sheets';
import { Icon, VipIcon, type IconName } from '@/components/brand/icons';
import { Color, Font, Space, themed } from '@/constants/brand';
import { useIsDemo } from '@/lib/account';
import { useMarket } from '@/lib/market';
import { planOf, PLANS, useSaveProfile, useStorage } from '@/lib/me';
import { centsUsd, useMyPayments } from '@/lib/payments';
import { myId } from '@/lib/people';
import { changeMyPhoto, clearMyPhoto } from '@/lib/my-photo';
import { dotDate } from '@/lib/projects';
import { editorFull } from '@/lib/review';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/providers/auth-provider';
import { useOverlay } from '@/providers/overlay-provider';
import { useProjects } from '@/providers/projects-provider';
import { useViewRole } from '@/providers/view-role';

const slide = new Keyframe({
  0: { opacity: 0, transform: [{ translateX: -44 }, { translateY: 20 }] },
  100: { opacity: 1, transform: [{ translateX: 0 }, { translateY: 0 }], easing: Easing.bezier(0.2, 0.8, 0.2, 1) },
}).duration(550);

export function quietLabel(start?: string, end?: string) {
  const f = (t?: string) => {
    const [h, m] = (t ?? '00:00').split(':').map(Number);
    const h12 = h % 12 === 0 ? 12 : h % 12;
    return `${h12}${m ? `:${String(m).padStart(2, '0')}` : ''} ${h < 12 ? 'am' : 'pm'}`;
  };
  return `Quiet ${f(start ?? '22:00')} – ${f(end ?? '08:00')}`;
}

function Row({ icon, iconColor, title, sub, onPress, right, first }: { icon?: IconName; iconColor?: string; title: string; sub?: string; onPress?: () => void; right?: React.ReactNode; first?: boolean }) {
  return (
    <Pressable accessibilityRole="button" disabled={!onPress} onPress={onPress} style={({ pressed }) => [styles.row, !first && styles.rowLine, pressed && styles.rowPressed]}>
      {icon && <Icon name={icon} size={20} color={iconColor ?? Color.white} />}
      <View style={styles.flex}>
        <Text style={styles.rowTitle}>{title}</Text>
        {sub ? <Text style={styles.meta}>{sub}</Text> : null}
      </View>
      {right ?? (onPress ? <Icon name="chev" size={18} /> : null)}
    </Pressable>
  );
}

export default function MeTab() {
  if (Platform.OS === 'web') return <AppOnlyPage what="Me" />;
  return <MeScreen />;
}

function MeScreen() {
  const insets = useSafeAreaInsets();
  const { profile, session, signOut, reloadProfile } = useAuth();
  const demo = useIsDemo();
  const { projects, addSamples, removeSamples } = useProjects();
  const hasSamples = projects.some((p) => p.is_sample);
  const [samplesBusy, setSamplesBusy] = useState(false);
  const { role, setRole, roles, addRole } = useViewRole();
  const { toast, openSheet, closeSheet } = useOverlay();
  const glass = useSharedValue(0);
  const market = useMarket();
  const save = useSaveProfile();
  const storage = useStorage();
  const [perm, requestPerm] = ImagePicker.useMediaLibraryPermissions();
  const [templates, setTemplates] = useState<number | null>(null);

  useEffect(() => {
    supabase
      .from('brief_templates')
      .select('id', { count: 'exact', head: true })
      .then(({ count }) => setTemplates(count ?? 0));
  }, []);

  const { rows: payRows } = useMyPayments();
  const paidByMe = (payRows ?? []).filter((p) => p.user_id === myId());
  const paidCents = paidByMe.filter((p) => ['paid', 'released'].includes(p.status)).reduce((s, p) => s + p.amount_cents + p.fee_cents, 0);
  const heldCents = paidByMe.filter((p) => p.status === 'paid').reduce((s, p) => s + p.amount_cents, 0);
  const plan = planOf(profile);
  const P = PLANS[plan];
  const pct = Math.min(100, (storage.total / (P.gb * 1e9)) * 100);
  const editorView = role === 'editor';

  /* Sample projects: new accounts start empty; this adds or removes the Maya/Leo demo. */
  async function toggleSamples(on: boolean) {
    if (samplesBusy) return;
    setSamplesBusy(true);
    const problem = on ? await addSamples() : await removeSamples();
    setSamplesBusy(false);
    toast(problem ?? (on ? 'Sample projects added' : 'Sample projects removed'), undefined, false);
  }

  function pickPhoto(source: 'library' | 'camera') {
    if (!session) return;
    closeSheet();
    changeMyPhoto(session.user.id, async () => {
      await reloadProfile();
    }, (msg) => toast(msg), source);
  }

  /* prototype meAvatar: the Profile photo sheet */
  function photoSheet() {
    openSheet(
      <View>
        <Text style={[styles.t20, { marginTop: 4, marginBottom: 4 }]}>Profile photo</Text>
        <Text style={[styles.meta, { marginBottom: 14 }]}>Editors see it on every project.</Text>
        <View style={styles.list}>
          <Row first icon="image" title="Choose from your photos" onPress={() => onPhoto()} />
          <Row icon="camera" title="Take a photo" onPress={() => pickPhoto('camera')} />
          <Row
            icon="close"
            title="Use my color"
            right={<View />}
            onPress={async () => {
              closeSheet();
              if (!session) return;
              const err = await clearMyPhoto(session.user.id);
              await reloadProfile();
              toast(err ?? 'Using your color');
            }}
          />
        </View>
        <View style={{ height: 12 }} />
      </View>,
    );
  }

  /* prototype accounts: Switch account (creator ↔ editor view of the same account) */
  function accountsSheet() {
    // Both views are you. Only the demo account plays the sample editor (Leo) in the editor view.
    const me = editorView && demo ? 'L' : 'M';
    const other = !editorView && demo ? 'L' : 'M';
    const nm = (k: string) => (k === 'M' ? profile?.name || 'You' : editorFull('L'));
    const rl = (k: 'me' | 'other') => ((k === 'me') === editorView ? 'Editor' : 'Creator');
    const otherRole = editorView ? 'creator' : 'editor';
    const hasOther = roles.includes(otherRole);
    openSheet(
      <View>
        <Text style={[styles.t20, { marginTop: 4, marginBottom: 12 }]}>Switch account</Text>
        <View style={styles.list}>
          <View style={styles.row}>
            <Avatar k={me} size={36} view={editorView ? 'editor' : 'creator'} />
            <View style={styles.flex}>
              <Text style={[styles.rowTitle, { fontSize: 16 }]}>{nm(me)}</Text>
              <Text style={styles.meta}>{rl('me')} · signed in</Text>
            </View>
            <View style={styles.tick}>
              <Icon name="check" size={14} strokeWidth={2.6} color={Color.black} />
            </View>
          </View>
          {hasOther ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                closeSheet();
                setRole(otherRole);
                router.navigate('/');
                toast(`Now in ${otherRole} view`, undefined, false);
              }}
              style={({ pressed }) => [styles.row, styles.rowLine, pressed && styles.rowPressed]}>
              <Avatar k={other} size={36} view={otherRole} />
              <View style={styles.flex}>
                <Text style={[styles.rowTitle, { fontSize: 16 }]}>{nm(other)}</Text>
                <Text style={styles.meta}>{rl('other')}</Text>
              </View>
              <Icon name="chev" size={18} />
            </Pressable>
          ) : (
            // Never automatic (020): you add the other view yourself.
            <Pressable
              accessibilityRole="button"
              onPress={async () => {
                closeSheet();
                const ok = await addRole(otherRole);
                if (!ok) {
                  toast("Couldn't add that · check your connection", undefined, false);
                  return;
                }
                router.navigate('/');
                toast(`You're ${otherRole === 'editor' ? 'an editor' : 'a creator'} too · now in ${otherRole} view`, undefined, false);
              }}
              style={({ pressed }) => [styles.row, styles.rowLine, pressed && styles.rowPressed]}>
              <View style={styles.addAcct}>
                <Icon name={otherRole === 'editor' ? 'pen' : 'video'} size={18} />
              </View>
              <View style={styles.flex}>
                <Text style={[styles.rowTitle, { fontSize: 16 }]}>Become {otherRole === 'editor' ? 'an editor' : 'a creator'} too</Text>
                <Text style={styles.meta}>{otherRole === 'editor' ? 'Edit for other creators' : 'Start your own projects'} · same account</Text>
              </View>
              <Icon name="chev" size={18} />
            </Pressable>
          )}
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              closeSheet();
              toast('To add another account, sign out and sign in with that email', undefined, false);
            }}
            style={({ pressed }) => [styles.row, styles.rowLine, pressed && styles.rowPressed]}>
            <View style={styles.addAcct}>
              <Icon name="plus" size={18} />
            </View>
            <Text style={[styles.rowTitle, styles.flex, { fontSize: 16 }]}>Add account</Text>
          </Pressable>
        </View>
        <View style={{ height: 12 }} />
      </View>,
    );
  }

  function onPhoto() {
    closeSheet();
    if (!session) return;
    // Ask for Photos only once (the very first time); after that the library opens at once.
    if (perm && perm.status === 'undetermined' && perm.canAskAgain) {
      requestPerm().then((r) => {
        if (r.granted) changeMyPhoto(session.user.id, reloadProfile, (msg) => toast(msg));
      });
      return;
    }
    changeMyPhoto(session.user.id, async () => {
      await reloadProfile();
    }, (msg) => toast(msg));
  }

  async function toggleNotify(on: boolean) {
    if (on) {
      const p = await Notifications.requestPermissionsAsync();
      if (!p.granted) toast('Allow notifications in Settings to get them on this phone', undefined, false);
    }
    const err = await save({ notify_on: on });
    if (err) toast(err);
  }

  // Editor view: the editor's own Me (prototype edMe); switch account, sign out, notifications stay real.
  if (editorView) return <EdMe onSwitchAccount={accountsSheet} onSignOut={signOut} notifyOn={profile?.notify_on ?? true} onNotify={toggleNotify} />;

  const credits = plan === 'svip' ? 'Unlimited' : String(profile?.ai_credits ?? P.credits ?? 0);
  const used = storage.total / 1e9;
  const usedLabel = used >= 10 ? Math.round(used) : used >= 1 ? used.toFixed(1) : used > 0 ? used.toFixed(2) : '0';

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
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Change photo"
              disabled={editorView}
              onPress={photoSheet}
              hitSlop={6}
              style={({ pressed }) => [pressed && { opacity: 0.6 }]}>
              <Avatar k={editorView ? 'L' : 'M'} size={64} />
              {!editorView && (
                <View style={styles.pencil}>
                  <Icon name="pen" size={13} strokeWidth={1.9} />
                </View>
              )}
            </Pressable>
            <View style={styles.flex}>
              <View style={styles.nameRow}>
                <Pressable accessibilityRole="button" accessibilityLabel="Edit profile" disabled={editorView} onPress={() => router.push('/profile-edit')} style={({ pressed }) => [{ flexShrink: 1 }, pressed && { opacity: 0.6 }]}>
                  <Text style={styles.t28} numberOfLines={1}>
                    {editorView ? 'Leo' : profile?.name || 'You'}
                  </Text>
                </Pressable>
                <Chip label="Switch account" height={28} fontSize={13} onPress={accountsSheet} style={{ paddingHorizontal: 12 }} />
              </View>
              <Text style={styles.meta}>
                {editorView ? 'Editor' : 'Creator'}
                {profile?.city ? ` · ${profile.city}` : ''}
              </Text>
            </View>
          </Animated.View>

          {/* .mecard: plan, storage, AI credits in one card */}
          <View style={styles.mecard}>
          <Pressable accessibilityRole="button" accessibilityLabel={`${P.tier} plan`} onPress={() => router.push('/plan')} style={({ pressed }) => [pressed && { opacity: 0.7 }]}>
            <View style={styles.mtop}>
              {plan !== 'free' && <VipIcon tier={plan} size={34} />}
              <View style={styles.flex}>
                <Text style={styles.tier}>{P.tier}</Text>
                <Text style={styles.meta}>{plan === 'free' ? P.short : profile?.trial_ends_at ? `Renews ${dotDate(profile.trial_ends_at)}` : 'Renews monthly'}</Text>
              </View>
              <View style={styles.mlink}>
                <Text style={styles.mlinkText}>Plan</Text>
                <Icon name="chev" size={16} color={Color.violet} />
              </View>
            </View>
            <View style={styles.mrow}>
              <Text style={styles.meta}>Storage</Text>
              <Text style={styles.meta}>
                <Text style={styles.mb}>{storage.loading ? '…' : usedLabel}</Text> of {P.gbLabel}
              </Text>
            </View>
            <View style={styles.bar}>
              <View style={[styles.barFill, { width: `${Math.max(pct, storage.total ? 1 : 0)}%` }]} />
            </View>
          </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel="AI credits" onPress={() => router.push('/credits')} style={[styles.mrow, { marginTop: 12 }]}>
              <View style={styles.aiLabel}>
                <Icon name="spark" size={16} color={Color.violet} />
                <Text style={styles.meta}>AI credits</Text>
              </View>
              <Text style={styles.meta}>
                <Text style={styles.mb}>{credits}</Text>
                {plan === 'svip' ? '' : ' left'}
              </Text>
            </Pressable>
          </View>

          <View style={[styles.list, { marginTop: 24 }]}>
            <Row first title={editorView ? 'Payments and earnings' : 'Payments'} sub={payRows === null ? '…' : !paidCents ? 'Nothing yet' : heldCents ? `${centsUsd(paidCents)} paid · ${centsUsd(heldCents)} held until approval` : `${centsUsd(paidCents)} paid`} onPress={() => router.push('/payments')} />
            {!editorView && <Row title="Brief templates" sub={templates === null ? '…' : templates === 0 ? 'None yet' : `${templates} saved`} onPress={() => router.push('/templates')} />}
            <Row title="Notifications" sub={quietLabel(profile?.quiet_start, profile?.quiet_end)} onPress={() => router.push('/notifications')} right={<Toggle label="Notifications" on={profile?.notify_on ?? true} onChange={toggleNotify} />} />
            {!editorView && <Row title="Saved editors" sub={`${market.saved.length} saved`} onPress={() => router.push('/saved')} />}
            <Row title="Password" sub="Log in with email and password" onPress={() => openSheet(<PasswordSheet onDone={closeSheet} />)} />
            <Row title="Invite friends" sub={editorView ? 'Bring creators you work with · they join free' : 'Bring your editor or creator friends · they join free'} onPress={() => shareDuoreels(editorView ? 'creator' : 'friend')} />
            {/* Sample projects belong to the demo account only (the server checks too). */}
            {!editorView && demo && (
              <Row
                title="Sample projects"
                sub={samplesBusy ? '…' : hasSamples ? 'Maya and Leo demo · shown' : 'Off · your projects only'}
                right={<Toggle label="Sample projects" on={hasSamples} onChange={(on) => toggleSamples(on)} />}
              />
            )}
          </View>

          <Pressable accessibilityRole="button" onPress={signOut} style={({ pressed }) => [styles.signOut, pressed && { opacity: 0.6 }]}>
            <Text style={[styles.rowTitle, { fontSize: 14, color: Color.text2, textAlign: 'center' }]}>Sign out</Text>
          </Pressable>

          {/* Last on the page: your data, and deleting the account (Apple 5.1.1(v)). */}
          <AccountRows style={{ marginTop: 8 }} />
        </View>
      </ScrollView>
      <Masthead glass={glass} />
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  screen: { flex: 1, backgroundColor: Color.black },
  pad: { paddingHorizontal: Space.screenEdge },
  flex: { flex: 1, minWidth: 0 },
  head: { flexDirection: 'row', gap: 14, alignItems: 'center' },
  // Pencil badge: 26 pt Control circle with a 3 pt black ring.
  pencil: { position: 'absolute', right: -2, bottom: -2, width: 26, height: 26, borderRadius: 13, backgroundColor: Color.control, borderWidth: 3, borderColor: Color.black, alignItems: 'center', justifyContent: 'center' },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap' },
  t28: { fontFamily: Font.bold, fontSize: 28, lineHeight: 32, color: Color.white },
  t20: { fontFamily: Font.bold, fontSize: 20, lineHeight: 24, color: Color.white },
  meta: { fontFamily: Font.regular, fontSize: 14, lineHeight: 20, color: Color.meta },
  mecard: { marginTop: 22, padding: 16, borderRadius: 12, backgroundColor: Color.surface },
  mtop: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 16 },
  tier: { fontFamily: Font.display, fontSize: 24, lineHeight: 28, paddingTop: 2, letterSpacing: 0.7, color: Color.white },
  mlink: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  mlinkText: { fontFamily: Font.semibold, fontSize: 14, lineHeight: 18, color: Color.violet },
  // .mrow also gets 12 px top/bottom padding from a later .mrow rule in the prototype
  mrow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, paddingVertical: 12 },
  mb: { fontFamily: Font.semibold, color: Color.white },
  aiLabel: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  list: { borderRadius: 12, backgroundColor: Color.surface, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 },
  rowLine: { borderTopWidth: 1, borderTopColor: '#2A2A2E' },
  rowPressed: { backgroundColor: '#26262A' },
  rowTitle: { fontFamily: Font.semibold, fontSize: 15, lineHeight: 20, color: Color.white },
  bar: { height: 4, borderRadius: 4, backgroundColor: Color.control, overflow: 'hidden' },
  barFill: { height: 4, borderRadius: 4, backgroundColor: Color.violet },
  tick: { width: 22, height: 22, borderRadius: 11, backgroundColor: Color.violet, alignItems: 'center', justifyContent: 'center' },
  addAcct: { width: 36, height: 36, borderRadius: 18, backgroundColor: Color.control, alignItems: 'center', justifyContent: 'center' },
  signOut: { marginTop: 24, paddingVertical: 14 },
}));
