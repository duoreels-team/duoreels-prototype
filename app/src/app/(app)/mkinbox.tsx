/**
 * Messages → Marketplace (prototype V.mkinbox): chats with editors you asked about but
 * haven't hired yet, and "Find an editor".
 * Editor view (2edde01): creators who asked about you, and "Edit my page".
 */
import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BigButton } from '@/components/brand/bits';
import { InlineError } from '@/components/brand/error-state';
import { PageTop } from '@/components/brand/top-bar';
import { SecButton } from '@/components/editor/ed-bits';
import { ChatRow } from '@/components/messages/rows';
import { Color, Font, Space } from '@/constants/brand';
import { openChat, useChats } from '@/lib/chats';
import { edChat, ED_LAST, openEdChat } from '@/lib/ed-inbox';
import { useIsDemo } from '@/lib/account';
import { ED_INBOX, useEd } from '@/lib/ed-state';
import { useProjects } from '@/providers/projects-provider';
import { useViewRole } from '@/providers/view-role';
import { usePullRefresh } from '@/components/brand/pull-refresh';

export default function MarketInboxScreen() {
  const insets = useSafeAreaInsets();
  const { activity, projects, reloadActivity } = useProjects();
  const editorView = useViewRole().role === 'editor';
  const { loading, error: chatsFailed, chats, reload: reloadChats } = useChats(projects, activity, editorView ? 'editor' : 'creator');
  const refresh = usePullRefresh(() => Promise.all([reloadActivity(), reloadChats()]));
  const mk = chats.filter((c) => !c.hired);
  const ed = useEd();
  const demo = useIsDemo();
  const edMk = (demo ? ED_INBOX : []).map((m, i) => ({ m, i })).filter(({ m }) => m.mk);
  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <StatusBar style="light" />
      <PageTop title="Marketplace" sub={editorView ? 'Creators who asked about you' : 'Editors you asked about'} />
      <ScrollView refreshControl={refresh} contentContainerStyle={[styles.pad, { paddingBottom: 40 + insets.bottom }]}>
        <View style={styles.list}>
          {editorView ? (
            edMk.length || mk.length ? (
              <>
                {mk.map((c, i) => (
                  <ChatRow key={c.k} chat={c} first={i === 0} onPress={() => openChat(c, reloadActivity)} />
                ))}
                {edMk.map(({ m, i }, j) => (
                  <ChatRow key={i} chat={edChat(m, i, ed)} first={mk.length + j === 0} lastName={ED_LAST[m.by]} time={m.time} onPress={() => openEdChat(m.by)} />
                ))}
              </>
            ) : loading ? (
              <ActivityIndicator color={Color.violet} style={{ paddingVertical: 30 }} />
            ) : chatsFailed ? (
              <InlineError text="Couldn’t load your chats" onRetry={reloadChats} />
            ) : (
              <Text style={styles.empty}>No creators have asked about you yet · they show up here</Text>
            )
          ) : loading ? (
            <ActivityIndicator color={Color.violet} style={{ paddingVertical: 30 }} />
          ) : chatsFailed && !mk.length ? (
            <InlineError text="Couldn’t load your chats" onRetry={reloadChats} />
          ) : mk.length ? (
            mk.map((c, i) => <ChatRow key={c.k} chat={c} first={i === 0} onPress={() => openChat(c, reloadActivity)} />)
          ) : (
            <Text style={styles.empty}>No editor chats yet · editors you message from Marketplace show up here</Text>
          )}
        </View>
        {editorView ? (
          <SecButton label="Edit my page" icon="pen" onPress={() => router.push('/ed-page')} style={{ marginTop: 16 }} />
        ) : (
          <BigButton label="Find an editor" icon="bag" tone="control" onPress={() => router.navigate('/market')} style={{ marginTop: 16 }} />
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Color.black },
  pad: { paddingHorizontal: Space.screenEdge },
  list: { marginTop: 6, backgroundColor: Color.surface, borderRadius: 12, overflow: 'hidden' },
  empty: { fontFamily: Font.regular, fontSize: 14, lineHeight: 20, color: Color.meta, textAlign: 'center', paddingVertical: 30 },
});
