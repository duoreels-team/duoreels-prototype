/**
 * Messages → Marketplace (prototype V.mkinbox): chats with editors you asked about but
 * haven't hired yet, and "Find an editor".
 */
import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BigButton } from '@/components/brand/bits';
import { PageTop } from '@/components/brand/top-bar';
import { ChatRow } from '@/components/messages/rows';
import { Color, Font, Space } from '@/constants/brand';
import { openChat, useChats } from '@/lib/chats';
import { useProjects } from '@/providers/projects-provider';

export default function MarketInboxScreen() {
  const insets = useSafeAreaInsets();
  const { activity, projects, reloadActivity } = useProjects();
  const { loading, chats } = useChats(projects, activity);
  const mk = chats.filter((c) => !c.hired);
  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <StatusBar style="light" />
      <PageTop title="Marketplace" sub="Editors you asked about" />
      <ScrollView contentContainerStyle={[styles.pad, { paddingBottom: 40 + insets.bottom }]}>
        <View style={styles.list}>
          {loading ? (
            <ActivityIndicator color={Color.violet} style={{ paddingVertical: 30 }} />
          ) : mk.length ? (
            mk.map((c, i) => <ChatRow key={c.k} chat={c} first={i === 0} onPress={() => openChat(c, reloadActivity)} />)
          ) : (
            <Text style={styles.empty}>No editor chats yet.</Text>
          )}
        </View>
        <BigButton label="Find an editor" tone="control" onPress={() => router.navigate('/market')} style={{ marginTop: 16 }} />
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
