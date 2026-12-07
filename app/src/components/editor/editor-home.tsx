/**
 * Editor view · Home (prototype V['ed-home'], 2edde01): DUOREELS masthead with the laptop
 * (Work on a computer) + Messages, stripes, "<creator> invited you", In progress as two
 * lists of edRows (needs you, with a tag · the rest), ⋯ on each row (edMoreSheet), and the
 * Done rail ("Paid 10.30"). You play your demo editor on your own projects.
 */
import { router, useFocusEffect } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { Easing, Keyframe, useSharedValue } from 'react-native-reanimated';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Avatar, Cover34, IconButton, Section, Tag } from '@/components/brand/bits';
import { MAST, Masthead } from '@/components/brand/masthead';
import { StripeHeader } from '@/components/brand/stripe-header';
import { Icon, type IconName } from '@/components/brand/icons';
import { InviteClientsSheet } from '@/components/editor/ed-market';
import { EdMoreSheet } from '@/components/editor/ed-sheets';
import { usePullRefresh } from '@/components/brand/pull-refresh';
import { Color, Font, Space } from '@/constants/brand';
import { edOpen, edView, type EdP } from '@/lib/ed-projects';
import { useLive } from '@/lib/live';
import { usd } from '@/lib/me';
import { centsUsd, useMyPayments } from '@/lib/payments';
import { creatorKey, creatorName, isDemoMe, myId as meId, rememberPerson } from '@/lib/people';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/providers/auth-provider';
import { useOverlay } from '@/providers/overlay-provider';
import { useProjects, useSideProjects } from '@/providers/projects-provider';

const ED_FIRST_STEPS: [IconName, string, string, 'share' | 'page' | 'market'][] = [
  ['link', 'Share your page', 'Creators who open it can invite you', 'share'],
  ['user', 'Finish your page', 'Photo, packages and 3 reels', 'page'],
  ['bag', 'Get found in Marketplace', 'Open for work is on', 'market'],
];

const ease = Easing.bezier(0.2, 0.8, 0.2, 1);
const slideIn = (i: number) =>
  new Keyframe({
    0: { opacity: 0, transform: [{ translateX: -44 }, { translateY: 20 }] },
    100: { opacity: 1, transform: [{ translateX: 0 }, { translateY: 0 }], easing: ease },
  })
    .duration(550)
    .delay(i * 40);

export type PendingInvite = { id: string; project_id: string; editor_key: string; created_at: string };

export function usePendingInvites() {
  const [list, setList] = useState<PendingInvite[]>([]);
  const { session, profile } = useAuth();
  const demo = profile?.is_demo === true;
  const myId = session?.user.id;
  const load = useCallback(async () => {
    const { data } = await supabase.from('invites').select('id, project_id, editor_key, created_at').eq('status', 'pending').not('editor_key', 'is', null).order('created_at', { ascending: false });
    // Real accounts: only invites sent to you (the demo account accepts its own, to play the editor).
    setList(((data as PendingInvite[]) ?? []).filter((i) => demo || i.editor_key === myId));
  }, [demo, myId]);
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );
  // A new invite shows up by itself (020).
  useLive('invites', () => load());
  useLive('refresh', () => load());
  return { list, reload: load };
}

/**
 * The editor's projects (prototype EDP()): everything accepted (no pending invite),
 * not a draft, as EdP rows with the open-note count in the tag.
 */
export function useEdProjects() {
  const { profile } = useAuth();
  const { projects, reload } = useProjects();
  const side = useSideProjects('editor');
  const invites = usePendingInvites();
  const [openCounts, setOpenCounts] = useState<Record<string, number>>({});
  const mine = profile?.name || 'Your creator';
  // Rows say the creator's real name ("v2 · Gaby · due 12.9"), never mine (020).
  const me = mine;

  const pendingIds = useMemo(() => new Set(invites.list.map((i) => i.project_id)), [invites.list]);
  const joined = side.filter((p) => !p.is_draft && !pendingIds.has(p.id));
  const turnIds = joined.filter((p) => p.status === 'in_progress' && p.turn === 'them' && !p.asks_extra_day).map((p) => p.id);
  const turnKey = turnIds.join(',');

  // Open notes per project (what the creator sent and the editor hasn't ticked).
  useEffect(() => {
    let live = true;
    const ids = turnKey ? turnKey.split(',') : [];
    if (!ids.length) return;
    supabase
      .from('versions')
      .select('id, project_id, notes(id, status, done, by_key, kind)')
      .in('project_id', ids)
      .then(({ data }) => {
        if (!live) return;
        const counts: Record<string, number> = {};
        for (const v of (data as { project_id: string; notes: { status: string; done: boolean; by_key: string; kind: string }[] }[]) ?? []) {
          counts[v.project_id] = (counts[v.project_id] ?? 0) + v.notes.filter((n) => n.status === 'sent' && !n.done && n.by_key === 'M' && n.kind !== 'pin').length;
        }
        setOpenCounts(counts);
      });
    return () => {
      live = false;
    };
  }, [turnKey]);

  const list = joined.map((p) => edView(p, creatorName(p, mine), openCounts[p.id] ?? 0));
  return { list, me, invites, projects, reload };
}

/* ---------- one project row (prototype edRow) ---------- */

export function EdRow({ p, first }: { p: EdP; first?: boolean }) {
  const { openSheet } = useOverlay();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={p.t} onPress={() => edOpen(p)} style={({ pressed }) => [styles.row, !first && styles.rowLine, pressed && styles.rowPressed]}>
      <Cover34 project={p.project} width={48} radius={6} small />
      <View style={styles.flex}>
        <Text style={styles.wrowTitle} numberOfLines={1}>
          {p.t}
        </Text>
        <Text style={[styles.meta, { marginTop: 2 }]} numberOfLines={1}>
          {p.line}
        </Text>
        {p.tag && <Tag label={p.tag} tone="violet" height={24} style={{ marginTop: 6, alignSelf: 'flex-start' }} />}
      </View>
      <Avatar k={creatorKey(p.project)} size={24} />
      <IconButton name="more" size={20} color={Color.meta} width={30} label="More" onPress={() => openSheet(<EdMoreSheet id={p.id} />)} style={{ marginRight: -6 }} />
    </Pressable>
  );
}

export function EdList({ items, style }: { items: EdP[]; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[styles.list, style]}>
      {items.map((p, i) => (
        <Animated.View key={p.id} entering={slideIn(i + 1)}>
          <EdRow p={p} first={i === 0} />
        </Animated.View>
      ))}
    </View>
  );
}

export function EditorHome() {
  const insets = useSafeAreaInsets();
  const { list, me, invites, projects, reload } = useEdProjects();
  const { openSheet } = useOverlay();
  const glass = useSharedValue(0);
  const refresh = usePullRefresh(() => Promise.all([reload(), invites.reload()]), insets.top + MAST);

  const a1 = list.filter((p) => p.tag && p.st !== 'done');
  const a2 = list.filter((p) => !p.tag && p.st !== 'done');
  const done = list.filter((p) => p.st === 'done');
  const invite = invites.list[0];
  // A real creator's project isn't yours to read until you join: ask the server (017).
  const [remote, setRemote] = useState<{ id: string; project: { name: string; price: number | null; rounds: number }; creator: { name: string | null } } | null>(null);
  const local = invite ? projects.find((p) => p.id === invite.project_id) : null;
  useEffect(() => {
    if (!invite || local) return;
    let live = true;
    supabase.rpc('invite_for_me', { p_invite: invite.id }).then(({ data }) => {
      if (live) setRemote(data ?? null);
    });
    return () => {
      live = false;
    };
  }, [invite, local]);
  const inviteProject = local ?? (remote && invite && remote.id === invite.id ? remote.project : null);
  const inviter = local ? creatorName(local, me) : remote?.creator.name || 'A creator';
  // The person who invited you: their photo and initial, not yours (020).
  const inviterKey = local ? creatorKey(local) : invite ? `inviter-${invite.id}` : 'E';
  if (!local && invite && remote) rememberPerson(inviterKey, remote.creator.name || 'A creator', (remote.creator as { avatar_url?: string | null }).avatar_url, '#8E6CFF');
  // Sent to me this month (real payments, 023). The demo account shows its sample projects' prices.
  const { rows: payRows } = useMyPayments();
  const thisMonth = (iso: string | null | undefined) => !!iso && new Date(iso).getMonth() === new Date().getMonth() && new Date(iso).getFullYear() === new Date().getFullYear();
  const earned = isDemoMe()
    ? usd(projects.filter((p) => thisMonth(p.approved_at)).reduce((s, p) => s + (p.price ?? 0), 0))
    : centsUsd((payRows ?? []).filter((p) => p.editor_id === meId() && p.status === 'released' && thisMonth(p.released_at)).reduce((s, p) => s + p.amount_cents, 0));

  return (
    <View style={styles.screen}>
      <StatusBar style="light" />
      <ScrollView
        refreshControl={refresh}
        contentContainerStyle={{ paddingTop: insets.top + MAST, paddingBottom: 110 }}
        scrollEventThrottle={16}
        onScroll={(e) => {
          const on = e.nativeEvent.contentOffset.y > 6 ? 1 : 0;
          if (glass.get() !== on) glass.set(on);
        }}>
        <StripeHeader />
        <View style={styles.pad}>
          {invite && inviteProject && (
            <Animated.View entering={slideIn(0)}>
              <Pressable accessibilityRole="button" onPress={() => router.push(`/join/${invite.id}`)} style={styles.inviteCard}>
                <LinearGradient colors={[Color.surface, '#13203a']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
                <Avatar k={inviterKey} size={40} />
                <View style={styles.flex}>
                  <Text style={styles.rowTitle}>{inviter} invited you</Text>
                  <Text style={styles.meta}>
                    {inviteProject.name} · {usd(inviteProject.price ?? 75)} · {inviteProject.rounds} rounds
                  </Text>
                </View>
                <Icon name="chev" size={18} />
              </Pressable>
            </Animated.View>
          )}

          {/* New account (week 12): no projects yet. Three plain steps instead of empty sections. */}
          {list.length === 0 ? (
            <>
              <Section title="Get your first project" style={{ marginTop: 24 }} />
              <View style={styles.list}>
                {ED_FIRST_STEPS.map(([icon, title, sub, go], i) => (
                  <Pressable
                    key={title}
                    accessibilityRole="button"
                    onPress={() => (go === 'share' ? openSheet(<InviteClientsSheet />) : go === 'page' ? router.push('/ed-page') : router.navigate('/market'))}
                    style={({ pressed }) => [styles.row, i > 0 && styles.rowLine, pressed && styles.rowPressed]}>
                    <Icon name={icon} size={22} color={Color.white} />
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={styles.wrowTitle}>{title}</Text>
                      <Text style={styles.meta}>{sub}</Text>
                    </View>
                    <Icon name="chev" size={18} />
                  </Pressable>
                ))}
              </View>
              <Text style={[styles.meta, { marginTop: 14, marginHorizontal: 2 }]}>When a creator invites you, the project shows up here.</Text>
            </>
          ) : (
            <>
              <Section title={`In progress · ${a1.length + a2.length}`} action="See all ›" onAction={() => router.push('/ed-all')} style={{ marginTop: 24 }} />
              {a1.length > 0 && <EdList items={a1} />}
              {a2.length > 0 && <EdList items={a2} style={{ marginTop: a1.length ? 12 : 0 }} />}
              {a1.length + a2.length === 0 && <Text style={[styles.meta, { textAlign: 'center', paddingVertical: 24 }]}>Nothing needs you now.</Text>}
            </>
          )}

          {done.length > 0 && (
            <>
          <View style={styles.sec}>
            <Text style={styles.secText}>DONE · {done.length}</Text>
            <Text style={styles.meta}>{earned} this month</Text>
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -16 }} contentContainerStyle={{ paddingHorizontal: 16, gap: 10 }}>
            {done.map((p) => (
              <Pressable key={p.id} accessibilityRole="button" accessibilityLabel={p.t} onPress={() => edOpen(p)} style={{ width: 112 }}>
                <Cover34 project={p.project} width={112} radius={10} />
                <Text style={[styles.lab, { marginTop: 7 }]} numberOfLines={1}>
                  {p.t}
                </Text>
                <Text style={styles.meta}>{p.line}</Text>
              </Pressable>
            ))}
          </ScrollView>
            </>
          )}
        </View>
      </ScrollView>
      <Masthead title="Duoreels" glass={glass} web />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Color.black },
  pad: { paddingHorizontal: Space.screenEdge },
  flex: { flex: 1, minWidth: 0 },
  inviteCard: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 12, overflow: 'hidden' },
  rowTitle: { fontFamily: Font.semibold, fontSize: 15, lineHeight: 20, color: Color.white },
  meta: { fontFamily: Font.regular, fontSize: 14, lineHeight: 20, color: Color.meta },
  lab: { fontFamily: Font.semibold, fontSize: 14, lineHeight: 20, color: Color.white },
  list: { backgroundColor: Color.surface, borderRadius: 12, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 },
  rowLine: { borderTopWidth: 1, borderTopColor: '#2A2A2E' },
  rowPressed: { backgroundColor: '#26262A' },
  wrowTitle: { fontFamily: Font.semibold, fontSize: 15, lineHeight: 20, color: Color.white },
  sec: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 22, marginBottom: 10 },
  secText: { fontFamily: Font.semibold, fontSize: 14, lineHeight: 20, letterSpacing: 1.4, color: Color.meta },
});
