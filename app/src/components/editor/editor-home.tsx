/**
 * Editor view · Home (prototype V['ed-home'], 2c64f23): DUOREELS masthead + Messages,
 * stripes, "<you> invited you", In progress as two blocks of rows (your turn, with a
 * tag · waiting on the creator), Done rail with the paid date. You play your demo
 * editor on your own projects.
 */
import { router, useFocusEffect } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Animated, { Easing, Keyframe, useSharedValue } from 'react-native-reanimated';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Avatar, Cover34, Section, Tag } from '@/components/brand/bits';
import { MAST, Masthead } from '@/components/brand/masthead';
import { StripeHeader } from '@/components/brand/stripe-header';
import { Icon } from '@/components/brand/icons';
import { Color, Font, Space } from '@/constants/brand';
import { moneySummary, usd } from '@/lib/me';
import { doneDate, dotDate, editorName, type Project } from '@/lib/projects';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/providers/auth-provider';
import { useProjects } from '@/providers/projects-provider';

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
  const load = useCallback(async () => {
    const { data } = await supabase.from('invites').select('id, project_id, editor_key, created_at').eq('status', 'pending').not('editor_key', 'is', null).order('created_at', { ascending: false });
    setList((data as PendingInvite[]) ?? []);
  }, []);
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );
  return { list, reload: load };
}

export function EditorHome() {
  const insets = useSafeAreaInsets();
  const { profile } = useAuth();
  const { projects } = useProjects();
  const invites = usePendingInvites();
  const [openCounts, setOpenCounts] = useState<Record<string, number>>({});
  const me = profile?.name || 'Your creator';
  const glass = useSharedValue(0);
  const { width: screenW } = useWindowDimensions();
  const railW = Math.floor((screenW - Space.screenEdge - 2 * 10 - 26) / 3);

  // Projects you've accepted (no pending invite) are yours to edit.
  const pendingIds = useMemo(() => new Set(invites.list.map((i) => i.project_id)), [invites.list]);
  const inProgress = projects.filter((p) => p.status === 'in_progress' && !p.is_draft && !pendingIds.has(p.id));
  const yourTurn = inProgress.filter((p) => p.turn === 'them' && !p.asks_extra_day);
  const waiting = inProgress.filter((p) => p.turn === 'me' || p.asks_extra_day);
  const done = projects.filter((p) => p.status === 'done').slice(0, 8);
  const invite = invites.list[0];
  const inviteProject = invite ? projects.find((p) => p.id === invite.project_id) : null;
  const earned = moneySummary(projects).paidThisMonth;

  // Open notes per project (what the creator sent and the editor hasn't ticked).
  useEffect(() => {
    let live = true;
    const ids = yourTurn.map((p) => p.id);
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [yourTurn.map((p) => p.id).join(',')]);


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
          {invite && inviteProject && (
            <Animated.View entering={slideIn(0)}>
              <Pressable accessibilityRole="button" onPress={() => router.push(`/join/${invite.id}`)} style={styles.inviteCard}>
                <LinearGradient colors={[Color.surface, '#1A1430']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
                <Avatar k="M" size={40} />
                <View style={styles.flex}>
                  <Text style={styles.rowTitle}>{me} invited you</Text>
                  <Text style={styles.meta}>
                    {inviteProject.name} · ${inviteProject.price ?? 75} · {inviteProject.rounds} rounds
                  </Text>
                </View>
                <Icon name="chev" size={18} />
              </Pressable>
            </Animated.View>
          )}

          <Section title={`In progress · ${inProgress.length}`} action="See all ›" onAction={() => router.push({ pathname: '/all', params: { status: 'progress' } })} style={{ marginTop: 24 }} />

          {yourTurn.length > 0 && (
            <View style={styles.list}>
              {yourTurn.map((p, i) => {
                const n = openCounts[p.id] ?? 0;
                const tag = !p.current_version ? 'NEW PROJECT' : n ? `${n} NEW NOTE${n === 1 ? '' : 'S'}` : 'YOUR TURN';
                return (
                  <Animated.View key={p.id} entering={slideIn(i + 1)}>
                    <Pressable accessibilityRole="button" onPress={() => router.push(`/ed-project/${p.id}`)} style={({ pressed }) => [styles.row, i > 0 && styles.rowLine, pressed && styles.rowPressed]}>
                      <Cover34 project={p} width={48} radius={6} small />
                      <View style={styles.flex}>
                        <Text style={styles.wrowTitle} numberOfLines={1}>
                          {p.name}
                        </Text>
                        <Text style={[styles.meta, { marginTop: 2 }]} numberOfLines={1}>
                          v{Math.max(p.current_version, 1)} · {me} · due {dotDate(p.due_date)}
                        </Text>
                        <Tag label={tag} tone="violet" height={24} style={{ marginTop: 6, alignSelf: 'flex-start' }} />
                      </View>
                      <Avatar k="M" size={24} />
                    </Pressable>
                  </Animated.View>
                );
              })}
            </View>
          )}

          {waiting.length > 0 && (
            <View style={[styles.list, { marginTop: yourTurn.length ? 12 : 0 }]}>
              {waiting.map((p, i) => (
                <Pressable key={p.id} accessibilityRole="button" onPress={() => router.push(`/ed-project/${p.id}`)} style={({ pressed }) => [styles.row, i > 0 && styles.rowLine, pressed && styles.rowPressed]}>
                  <Cover34 project={p} width={48} radius={6} small />
                  <View style={styles.flex}>
                    <Text style={styles.wrowTitle} numberOfLines={1}>
                      {p.name}
                    </Text>
                    <Text style={[styles.meta, { marginTop: 2 }]} numberOfLines={1}>
                      v{Math.max(p.current_version, 1)} · {me} · {p.asks_extra_day ? 'asked for +1 day' : p.new_version ? 'reviewing' : `due ${dotDate(p.due_date)}`}
                    </Text>
                  </View>
                  <Avatar k="M" size={24} />
                </Pressable>
              ))}
            </View>
          )}
          {inProgress.length === 0 && <Text style={[styles.meta, { textAlign: 'center', paddingVertical: 24 }]}>Nothing needs you now.</Text>}

          <View style={styles.sec}>
            <Text style={styles.secText}>DONE · {done.length}</Text>
            <Text style={styles.meta}>{usd(earned)} this month</Text>
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -16 }} contentContainerStyle={{ paddingHorizontal: 16, gap: 10 }}>
            {done.map((p) => (
              <Pressable key={p.id} accessibilityRole="button" onPress={() => router.push(`/ed-project/${p.id}`)} style={{ width: railW }}>
                <Cover34 project={p} width={railW} radius={10} />
                <Text style={[styles.lab, { marginTop: 7 }]} numberOfLines={1}>
                  {p.name}
                </Text>
                <Text style={styles.meta}>Paid {doneDate(p)}</Text>
              </Pressable>
            ))}
          </ScrollView>
          <Text style={[styles.meta, { marginTop: 18 }]}>Editor view · you&apos;re playing {editorName(yourTurn[0] ?? waiting[0] ?? projects[0] ?? ({ editor_keys: ['L'] } as unknown as Project))} on your own projects.</Text>
        </View>
      </ScrollView>
      <Masthead title="Duoreels" glass={glass} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Color.black },
  pad: { paddingHorizontal: Space.screenEdge },
  flex: { flex: 1, minWidth: 0 },
  wm: { flex: 1, fontFamily: Font.display, fontSize: 30, lineHeight: 34, paddingTop: 2, letterSpacing: 0.6, color: Color.white },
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
