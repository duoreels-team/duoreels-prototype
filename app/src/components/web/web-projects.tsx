/**
 * Web, wide screens: the editor's Projects page laid out for a browser (web.html):
 * big PROJECTS title, slanted tabs Your turn / Waiting on creators / Done, and a
 * responsive grid of project cards (cover, title, price, meta line, tag).
 */
import { Image } from 'expo-image';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { Avatar, Tag } from '@/components/brand/bits';
import { useEdProjects } from '@/components/editor/editor-home';
import { Color, Font } from '@/constants/brand';
import { edOpen, type EdP, type EdStatus } from '@/lib/ed-projects';
import { creatorKey } from '@/lib/people';
import { mmss, useCover } from '@/lib/projects';

const TABS: { k: EdStatus; label: string }[] = [
  { k: 'turn', label: 'Your turn' },
  { k: 'wait', label: 'Waiting on creators' },
  { k: 'done', label: 'Done' },
];

export function WebProjects() {
  const { list } = useEdProjects();
  const { width } = useWindowDimensions();
  const [tab, setTab] = useState<EdStatus>('turn');
  const main = width - 232; // sidebar
  const cols = main > 1500 ? 4 : main > 1100 ? 3 : 2;
  const items = list.filter((p) => p.st === tab);

  return (
    <ScrollView style={styles.flex} contentContainerStyle={styles.page}>
      <Text style={styles.title} accessibilityRole="header">PROJECTS</Text>
      <View style={styles.tabs}>
        {TABS.map((t) => {
          const n = list.filter((p) => p.st === t.k).length;
          const on = t.k === tab;
          return (
            <Pressable key={t.k} accessibilityRole="tab" accessibilityState={{ selected: on }} onPress={() => setTab(t.k)} style={[styles.tab, on && styles.tabOn]}>
              <Text style={[styles.tabText, on && styles.tabTextOn]}>{`${t.label} · ${n}`}</Text>
            </Pressable>
          );
        })}
      </View>
      {items.length === 0 ? (
        <Text style={styles.empty}>
          {list.length === 0 ? 'No projects yet. When a creator invites you, the project shows up here.' : 'Nothing here right now.'}
        </Text>
      ) : (
        <View style={styles.grid}>
          {items.map((p) => (
            <View key={p.id} style={{ width: `${100 / cols}%`, padding: 12 }}>
              <Card p={p} />
            </View>
          ))}
        </View>
      )}
      <Text style={styles.foot}>Same account as the app. A note you tick here is ticked on your phone, and the creator sees it right away.</Text>
    </ScrollView>
  );
}

function Card({ p }: { p: EdP }) {
  const source = useCover(p.project);
  const [hover, setHover] = useState(false);
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={p.t}
      onPress={() => edOpen(p)}
      onHoverIn={() => setHover(true)}
      onHoverOut={() => setHover(false)}
      style={[styles.card, hover && styles.cardHover]}>
      <View style={styles.cover}>
        {source && <Image source={source} style={StyleSheet.absoluteFill} contentFit="cover" transition={150} />}
        <View style={styles.cut}>
          <Text style={styles.cutText}>{mmss(p.project.duration_seconds)}</Text>
        </View>
      </View>
      <View style={styles.body}>
        <View style={styles.row}>
          <Text style={styles.cardTitle} numberOfLines={1}>{p.t}</Text>
          <Text style={styles.price}>${p.price}</Text>
        </View>
        <View style={[styles.row, { justifyContent: 'flex-start', gap: 8, marginTop: 6 }]}>
          <Avatar k={creatorKey(p.project)} size={22} />
          <Text style={styles.meta} numberOfLines={1}>{p.line}</Text>
        </View>
        {p.tag && <Tag label={p.tag} tone="violet" height={26} style={{ marginTop: 12, alignSelf: 'flex-start' }} />}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  page: { paddingHorizontal: 48, paddingTop: 40, paddingBottom: 64, maxWidth: 1600, width: '100%', alignSelf: 'center' },
  title: { fontFamily: Font.display, fontSize: 72, lineHeight: 76, paddingTop: 4, color: Color.white, letterSpacing: 0.7 },
  tabs: { flexDirection: 'row', gap: 10, marginTop: 24, marginBottom: 12 },
  tab: { height: 40, paddingHorizontal: 18, justifyContent: 'center', borderWidth: 1, borderColor: '#3A3A42', transform: [{ skewX: '-14deg' }] },
  tabOn: { borderColor: Color.white },
  tabText: { fontFamily: Font.semibold, fontSize: 15, color: Color.text2, transform: [{ skewX: '14deg' }] },
  tabTextOn: { color: Color.white },
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -12 },
  card: { backgroundColor: Color.surface, borderRadius: 16, overflow: 'hidden' },
  cardHover: { backgroundColor: '#232326', transform: [{ translateY: -2 }] },
  cover: { aspectRatio: 4 / 3, backgroundColor: '#111' },
  cut: { position: 'absolute', left: 10, bottom: 10, paddingHorizontal: 7, paddingVertical: 3, borderRadius: 6, backgroundColor: 'rgba(0,0,0,0.6)' },
  cutText: { fontFamily: Font.mono, fontSize: 13, color: Color.white },
  body: { padding: 16 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  cardTitle: { flex: 1, fontFamily: Font.semibold, fontSize: 18, color: Color.white },
  price: { fontFamily: Font.display, fontSize: 26, color: Color.white, marginLeft: 12 },
  meta: { flex: 1, fontFamily: Font.regular, fontSize: 14, color: Color.meta },
  empty: { fontFamily: Font.regular, fontSize: 16, color: Color.meta, marginTop: 24 },
  foot: { fontFamily: Font.regular, fontSize: 14, color: Color.meta, marginTop: 28 },
});
