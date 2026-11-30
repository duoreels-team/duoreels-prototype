/**
 * Messages (prototype V.activity, 2c64f23), Messenger style: big MESSAGES title, one
 * search bar, All / Unread chips, the Marketplace folder (editors you only asked about),
 * your chats (newest first, tap = open the chat), and a quiet "Project updates" link.
 */
import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, { Easing, Keyframe } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Chip } from '@/components/brand/bits';
import { Icon } from '@/components/brand/icons';
import { SearchBar } from '@/components/brand/search-bar';
import { StripeHeader } from '@/components/brand/stripe-header';
import { PageTop } from '@/components/brand/top-bar';
import { ChatRow, FolderRow } from '@/components/messages/rows';
import { Color, Font, Space } from '@/constants/brand';
import { openChat, useChats } from '@/lib/chats';
import { person } from '@/lib/people';
import { useProjects } from '@/providers/projects-provider';

const slideIn = (i: number) =>
  new Keyframe({
    0: { opacity: 0, transform: [{ translateX: -44 }, { translateY: 20 }] },
    100: { opacity: 1, transform: [{ translateX: 0 }, { translateY: 0 }], easing: Easing.bezier(0.2, 0.8, 0.2, 1) },
  })
    .duration(550)
    .delay(Math.min(i, 7) * 40);

export default function MessagesScreen() {
  const insets = useSafeAreaInsets();
  const { activity, projects, reloadActivity } = useProjects();
  const { loading, chats } = useChats(projects, activity);
  const [tab, setTab] = useState<'all' | 'unread'>('all');
  const [q, setQ] = useState('');

  useEffect(() => {
    reloadActivity();
  }, [reloadActivity]);

  const mine = chats.filter((c) => c.hired);
  const mk = chats.filter((c) => !c.hired);
  const updates = activity.filter((a) => a.action !== 'thread' && a.unread).length;
  const needle = q.trim().toLowerCase();
  const list = mine
    .filter((c) => tab === 'all' || c.unread)
    .filter((c) => !needle || `${person(c.k).name} ${c.project ?? ''} ${c.last.body}`.toLowerCase().includes(needle));

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <StatusBar style="light" />
      <PageTop title="" />
      <ScrollView contentContainerStyle={{ paddingBottom: 40 + insets.bottom }} keyboardShouldPersistTaps="handled">
        <StripeHeader />
        <View style={styles.pad}>
          <Text style={styles.ptitle}>MESSAGES</Text>
          <SearchBar value={q} onChange={setQ} placeholder="Search people and projects" />
          <View style={styles.chips}>
            <Chip label="All" on={tab === 'all'} onPress={() => setTab('all')} />
            <Chip label={`Unread · ${mine.filter((c) => c.unread).length}`} on={tab === 'unread'} onPress={() => setTab('unread')} />
          </View>

          <View style={[styles.list, { marginTop: 14 }]}>
            <FolderRow
              icon="bag"
              title="Marketplace"
              sub={mk.length ? `${mk.length} editor${mk.length > 1 ? 's' : ''} you asked about` : 'Chats with editors you haven’t hired'}
              count={mk.filter((c) => c.unread).length}
              onPress={() => router.push('/mkinbox')}
            />
          </View>

          <View style={[styles.list, { marginTop: 12 }]}>
            {loading ? (
              <ActivityIndicator color={Color.violet} style={{ paddingVertical: 30 }} />
            ) : list.length ? (
              list.map((c, i) => (
                <Animated.View key={c.k} entering={slideIn(i)}>
                  <ChatRow chat={c} first={i === 0} onPress={() => openChat(c, reloadActivity)} />
                </Animated.View>
              ))
            ) : (
              <Text style={styles.empty}>{tab === 'unread' ? 'Nothing unread.' : needle ? 'No chats match.' : 'No chats yet. Message an editor from a project.'}</Text>
            )}
          </View>

          <Pressable accessibilityRole="button" onPress={() => router.push('/updates')} style={({ pressed }) => [styles.updrow, pressed && { opacity: 0.6 }]}>
            <Icon name="bell" size={16} color={Color.meta} />
            <Text style={styles.updText}>Project updates{updates ? ` · ${updates} new` : ''}</Text>
            <Icon name="chev" size={14} color={Color.meta} />
          </Pressable>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Color.black },
  pad: { paddingHorizontal: Space.screenEdge },
  ptitle: { fontFamily: Font.display, fontSize: 48, lineHeight: 50, paddingTop: 4, letterSpacing: 0.24, color: Color.white },
  chips: { flexDirection: 'row', gap: 8, marginTop: 12 },
  list: { backgroundColor: Color.surface, borderRadius: 12, overflow: 'hidden' },
  empty: { fontFamily: Font.regular, fontSize: 14, lineHeight: 20, color: Color.meta, textAlign: 'center', paddingVertical: 30, paddingHorizontal: 10 },
  updrow: { flexDirection: 'row', alignItems: 'center', alignSelf: 'center', gap: 8, marginTop: 18, paddingVertical: 8, paddingHorizontal: 4 },
  updText: { fontFamily: Font.medium, fontSize: 14, lineHeight: 18, color: Color.meta },
});
