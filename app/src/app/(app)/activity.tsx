/**
 * Messages (prototype V.activity, 2c64f23), Messenger style: big MESSAGES title, one
 * search bar, All / Unread chips, the Marketplace folder (editors you only asked about),
 * your chats (newest first, tap = open the chat), and a quiet "Project updates" link.
 * Editor view (prototype INB / isMk, 2edde01): the demo editor inbox — chats with your
 * creator, and creators who asked about you in the Marketplace folder.
 */
import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, { Easing, Keyframe } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Seg } from '@/components/brand/bits';
import { InlineError } from '@/components/brand/error-state';
import { Icon } from '@/components/brand/icons';
import { SearchBar } from '@/components/brand/search-bar';
import { StripeHeader } from '@/components/brand/stripe-header';
import { PageTop } from '@/components/brand/top-bar';
import { ChatRow, FolderRow } from '@/components/messages/rows';
import { Color, Font, Space } from '@/constants/brand';
import { openChat, useChats } from '@/lib/chats';
import { edChat, edFullName, ED_LAST, edUnread, openEdChat } from '@/lib/ed-inbox';
import { useIsDemo } from '@/lib/account';
import { ED_ACTIVITY, ED_INBOX, useEd } from '@/lib/ed-state';
import { person } from '@/lib/people';
import { useProjects } from '@/providers/projects-provider';
import { useViewRole } from '@/providers/view-role';
import { usePullRefresh } from '@/components/brand/pull-refresh';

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
  const editorView = useViewRole().role === 'editor';
  // Editor view: real creators who messaged you (018); creator view: editors you reached out to.
  const { loading, error: chatsFailed, chats, reload: reloadChats } = useChats(projects, activity, editorView ? 'editor' : 'creator');
  const refresh = usePullRefresh(() => Promise.all([reloadActivity(), reloadChats()]));
  const [tab, setTab] = useState<'all' | 'unread'>('all');
  const [q, setQ] = useState('');
  const ed = useEd();
  // The editor view's sample inbox and updates belong to the demo account only.
  const demo = useIsDemo();
  const inbox = demo ? ED_INBOX : [];

  useEffect(() => {
    reloadActivity();
  }, [reloadActivity]);

  const mine = chats.filter((c) => c.hired);
  const mk = chats.filter((c) => !c.hired);
  const updates = activity.filter((a) => a.action !== 'thread' && a.unread).length;
  const needle = q.trim().toLowerCase();

  // Editor view: the demo inbox (every chat with the creator stays a row, like the prototype).
  const edMine = inbox.map((m, i) => ({ m, i })).filter(({ m }) => !m.mk);
  const edMk = inbox.filter((m) => m.mk);
  const edList = edMine
    .filter(({ m }) => tab === 'all' || edUnread(m, ed))
    .filter(({ m }) => !needle || `${edFullName(m.by)} ${m.proj ?? ''} ${m.t}`.toLowerCase().includes(needle));
  const edUpdates = (demo ? ED_ACTIVITY : []).filter((a) => a.unread).length;

  const list = mine
    .filter((c) => tab === 'all' || c.unread)
    .filter((c) => !needle || `${person(c.k).name} ${c.project ?? ''} ${c.last.body}`.toLowerCase().includes(needle));

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <StatusBar style="light" />
      <PageTop title="" />
      <ScrollView refreshControl={refresh} contentContainerStyle={{ paddingBottom: 40 + insets.bottom }} keyboardShouldPersistTaps="handled">
        <StripeHeader />
        <View style={styles.pad}>
          <Text style={styles.ptitle}>MESSAGES</Text>
          <SearchBar value={q} onChange={setQ} placeholder="Search people and projects" />
          <Seg
            fit
            style={{ marginTop: 12 }}
            options={[['all', 'All'], ['unread', `Unread · ${(editorView ? edMine.filter(({ m }) => edUnread(m, ed)).length : 0) + mine.filter((c) => c.unread).length}`]] as const}
            value={tab as 'all' | 'unread'}
            onChange={(t) => setTab(t)}
          />

          <View style={[styles.list, { marginTop: 14 }]}>
            <FolderRow
              icon="bag"
              title="Marketplace"
              sub={editorView ? (edMk.length + mk.length ? `${edMk.length + mk.length} creator${edMk.length + mk.length > 1 ? 's' : ''} asked about you` : 'Creators who ask about you') : mk.length ? `${mk.length} editor${mk.length > 1 ? 's' : ''} you asked about` : 'Chats with editors you haven’t hired'}
              count={(editorView ? edMk.filter((m) => edUnread(m, ed)).length : 0) + mk.filter((c) => c.unread).length}
              onPress={() => router.push('/mkinbox')}
            />
          </View>

          <View style={[styles.list, { marginTop: 12 }]}>
            {editorView ? (
              edList.length || list.length ? (
                <>
                  {list.map((c, i) => (
                    <Animated.View key={c.k} entering={slideIn(i)}>
                      <ChatRow chat={c} first={i === 0} onPress={() => openChat(c, reloadActivity)} />
                    </Animated.View>
                  ))}
                  {edList.map(({ m, i }, j) => (
                    <Animated.View key={i} entering={slideIn(list.length + j)}>
                      <ChatRow chat={edChat(m, i, ed)} first={list.length + j === 0} lastName={ED_LAST[m.by]} time={m.time} onPress={() => openEdChat(m.by)} />
                    </Animated.View>
                  ))}
                </>
              ) : loading ? (
                <ActivityIndicator color={Color.violet} style={{ paddingVertical: 30 }} />
              ) : chatsFailed ? (
                <InlineError text="Couldn’t load your chats" onRetry={reloadChats} />
              ) : (
                <Text style={styles.empty}>{tab === 'unread' ? 'Nothing unread · you’re all caught up' : needle ? 'No chats match · try another name' : 'No chats yet · creators who invite you show up here'}</Text>
              )
            ) : loading ? (
              <ActivityIndicator color={Color.violet} style={{ paddingVertical: 30 }} />
            ) : chatsFailed && !list.length ? (
              <InlineError text="Couldn’t load your chats" onRetry={reloadChats} />
            ) : list.length ? (
              list.map((c, i) => (
                <Animated.View key={c.k} entering={slideIn(i)}>
                  <ChatRow chat={c} first={i === 0} onPress={() => openChat(c, reloadActivity)} />
                </Animated.View>
              ))
            ) : (
              <Text style={styles.empty}>{tab === 'unread' ? 'Nothing unread · you’re all caught up' : needle ? 'No chats match · try another name' : 'No chats yet · message an editor from Marketplace'}</Text>
            )}
          </View>

          <Pressable accessibilityRole="button" onPress={() => router.push('/updates')} style={({ pressed }) => [styles.updrow, pressed && { opacity: 0.6 }]}>
            <Icon name="bell" size={16} color={Color.meta} />
            <Text style={styles.updText}>Project updates{(editorView ? edUpdates : updates) ? ` · ${editorView ? edUpdates : updates} new` : ''}</Text>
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
  // .ptitle is 48 px at line-height 0.95 (45.6 px tall); keep room for the glyphs but take the same space
  ptitle: { fontFamily: Font.display, fontSize: 48, lineHeight: 50, paddingTop: 4, marginBottom: -8.4, letterSpacing: 0.24, color: Color.white },
  chips: { flexDirection: 'row', gap: 8, marginTop: 12 },
  list: { backgroundColor: Color.surface, borderRadius: 12, overflow: 'hidden' },
  empty: { fontFamily: Font.regular, fontSize: 14, lineHeight: 20, color: Color.meta, textAlign: 'center', paddingVertical: 30, paddingHorizontal: 10 },
  updrow: { flexDirection: 'row', alignItems: 'center', alignSelf: 'center', gap: 8, marginTop: 18, paddingVertical: 8, paddingHorizontal: 4 },
  updText: { fontFamily: Font.medium, fontSize: 14, lineHeight: 18, color: Color.meta },
});
