/**
 * Editor view · All projects (prototype V['ed-all'], 2edde01): Your turn · Waiting · Done,
 * the same edRows as Home, "Nothing here yet · projects you join show up here" when a filter is empty.
 */
import { StatusBar } from 'expo-status-bar';
import { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Seg } from '@/components/brand/bits';
import { PageTop } from '@/components/brand/top-bar';
import { EdList, useEdProjects } from '@/components/editor/editor-home';
import { Color, Font, Space } from '@/constants/brand';
import type { EdStatus } from '@/lib/ed-projects';

export default function EdAll() {
  const insets = useSafeAreaInsets();
  const { list, me } = useEdProjects();
  const [f, setF] = useState<EdStatus>('turn');
  const g: Record<EdStatus, typeof list> = {
    turn: list.filter((p) => p.st === 'turn'),
    wait: list.filter((p) => p.st === 'wait'),
    done: list.filter((p) => p.st === 'done'),
  };
  const items = g[f];

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <StatusBar style="light" />
      <PageTop title="All projects" sub={`With ${me} · ${list.length} projects`} />
      <ScrollView contentContainerStyle={[styles.pad, { paddingBottom: 40 + insets.bottom }]}>
        <Seg
          options={[
            ['turn', `Your turn · ${g.turn.length}`],
            ['wait', `Waiting · ${g.wait.length}`],
            ['done', `Done · ${g.done.length}`],
          ]}
          value={f}
          onChange={setF}
          style={{ marginTop: 4 }}
        />
        {items.length ? (
          <EdList key={f} items={items} style={{ marginTop: 16 }} />
        ) : (
          <View style={[styles.list, { marginTop: 16 }]}>
            <Text style={styles.empty}>Nothing here yet · projects you join show up here</Text>
          </View>
        )}
        {f === 'wait' && <Text style={[styles.meta, { marginTop: 12, marginHorizontal: 2 }]}>Creators are reviewing these. You get a notice when notes come in.</Text>}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Color.black },
  pad: { paddingHorizontal: Space.screenEdge },
  list: { backgroundColor: Color.surface, borderRadius: 12, overflow: 'hidden' },
  empty: { fontFamily: Font.regular, fontSize: 14, lineHeight: 20, color: Color.meta, textAlign: 'center', paddingVertical: 30, paddingHorizontal: 10 },
  meta: { fontFamily: Font.regular, fontSize: 14, lineHeight: 20, color: Color.meta },
});
