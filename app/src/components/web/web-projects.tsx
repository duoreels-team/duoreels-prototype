/**
 * Web Projects page (web.html), for creators and editors, at any width:
 * big PROJECTS title, slanted tabs, and a grid of project cards that goes from
 * 1 column on a phone to 4 on a big screen. Cards open the project.
 */
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { Tag } from '@/components/brand/bits';
import { useEdProjects } from '@/components/editor/editor-home';
import { Color, Font } from '@/constants/brand';
import { edOpen } from '@/lib/ed-projects';
import { metaLine, mmss, needsYou, tagFor, useCover, type Project, type TagTone } from '@/lib/projects';
import { useSideProjects } from '@/providers/projects-provider';
import { SIDEBAR_W, WIDE } from './web-frame';

type Tab = 'turn' | 'wait' | 'done';
type Item = { id: string; project: Project; title: string; line: string; tag: [string, TagTone] | null; price?: number; tab: Tab; open: () => void };

const LABELS: Record<'creator' | 'editor', Record<Tab, string>> = {
  creator: { turn: 'Your turn', wait: 'With editors', done: 'Done' },
  editor: { turn: 'Your turn', wait: 'Waiting on creators', done: 'Done' },
};

function useCreatorItems(): Item[] {
  const projects = useSideProjects('creator');
  return useMemo(
    () =>
      projects
        .filter((p) => !p.is_draft)
        .map((p) => ({
          id: p.id,
          project: p,
          title: p.name,
          line: metaLine(p),
          tag: tagFor(p),
          tab: p.status === 'done' ? 'done' : needsYou(p) ? 'turn' : 'wait',
          open: () => router.push(`/project/${p.id}`),
        })),
    [projects],
  );
}

function useEditorItems(): Item[] {
  const { list } = useEdProjects();
  return useMemo(
    () =>
      list.map((p) => ({
        id: p.id,
        project: p.project,
        title: p.t,
        line: p.line,
        tag: p.tag ? [p.tag, 'violet' as TagTone] : null,
        price: p.price,
        tab: p.st as Tab,
        open: () => edOpen(p),
      })),
    [list],
  );
}

export function WebProjects({ role }: { role: 'creator' | 'editor' }) {
  return role === 'editor' ? <EditorGrid /> : <CreatorGrid />;
}
function CreatorGrid() {
  return <Grid role="creator" items={useCreatorItems()} />;
}
function EditorGrid() {
  return <Grid role="editor" items={useEditorItems()} />;
}

function Grid({ role, items }: { role: 'creator' | 'editor'; items: Item[] }) {
  const { width } = useWindowDimensions();
  const main = width >= WIDE ? width - SIDEBAR_W : width;
  const cols = main > 1500 ? 4 : main > 1100 ? 3 : main > 620 ? 2 : 1;
  const small = main < 720;
  const firstTab: Tab = items.some((i) => i.tab === 'turn') || !items.length ? 'turn' : items.some((i) => i.tab === 'wait') ? 'wait' : 'done';
  const [picked, setTab] = useState<Tab | null>(null);
  const tab = picked ?? firstTab;
  const shown = items.filter((i) => i.tab === tab);

  return (
    <ScrollView style={styles.flex} contentContainerStyle={[styles.page, small && styles.pageSmall]}>
      <Text style={[styles.title, small && styles.titleSmall]} accessibilityRole="header">
        PROJECTS
      </Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabs}>
        {(['turn', 'wait', 'done'] as Tab[]).map((k) => {
          const n = items.filter((i) => i.tab === k).length;
          const on = k === tab;
          return (
            <Pressable key={k} accessibilityRole="tab" accessibilityState={{ selected: on }} onPress={() => setTab(k)} style={[styles.tab, on && styles.tabOn]}>
              <Text style={[styles.tabText, on && styles.tabTextOn]}>{`${LABELS[role][k]} · ${n}`}</Text>
            </Pressable>
          );
        })}
      </ScrollView>
      {shown.length === 0 ? (
        <Text style={styles.empty}>
          {items.length > 0
            ? 'Nothing here right now.'
            : role === 'editor'
              ? 'No projects yet. When a creator invites you, the project shows up here.'
              : 'No projects yet. Start one in the Duoreels iPhone app, then review it here on a big screen.'}
        </Text>
      ) : (
        <View style={styles.grid}>
          {shown.map((i) => (
            <View key={i.id} style={{ width: `${100 / cols}%`, padding: small ? 8 : 12 }}>
              <Card item={i} />
            </View>
          ))}
        </View>
      )}
      <Text style={styles.foot}>Same account as the app. A note you tick here is ticked on your phone, and the other person sees it right away.</Text>
    </ScrollView>
  );
}

function Card({ item }: { item: Item }) {
  const source = useCover(item.project);
  const [hover, setHover] = useState(false);
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={item.title}
      onPress={item.open}
      onHoverIn={() => setHover(true)}
      onHoverOut={() => setHover(false)}
      style={[styles.card, hover && styles.cardHover]}>
      <View style={styles.cover}>
        {source && <Image source={source} style={StyleSheet.absoluteFill} contentFit="cover" transition={150} />}
        {item.project.duration_seconds > 0 && (
          <View style={styles.cut}>
            <Text style={styles.cutText}>{mmss(item.project.duration_seconds)}</Text>
          </View>
        )}
      </View>
      <View style={styles.body}>
        <View style={styles.row}>
          <Text style={styles.cardTitle} numberOfLines={1}>
            {item.title}
          </Text>
          {item.price ? <Text style={styles.price}>${item.price}</Text> : null}
        </View>
        <Text style={styles.meta} numberOfLines={1}>
          {item.line}
        </Text>
        {item.tag && <Tag label={item.tag[0]} tone={item.tag[1]} height={26} style={{ marginTop: 12, alignSelf: 'flex-start' }} />}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  page: { paddingHorizontal: 48, paddingTop: 40, paddingBottom: 64, maxWidth: 1600, width: '100%', alignSelf: 'center' },
  pageSmall: { paddingHorizontal: 16, paddingTop: 20 },
  title: { fontFamily: Font.display, fontSize: 72, lineHeight: 76, paddingTop: 4, color: Color.white, letterSpacing: 0.7 },
  titleSmall: { fontSize: 48, lineHeight: 52 },
  tabs: { flexDirection: 'row', gap: 10, marginTop: 20, marginBottom: 12, paddingHorizontal: 4 },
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
  meta: { fontFamily: Font.regular, fontSize: 14, color: Color.meta, marginTop: 6 },
  empty: { fontFamily: Font.regular, fontSize: 16, lineHeight: 22, color: Color.meta, marginTop: 24 },
  foot: { fontFamily: Font.regular, fontSize: 14, lineHeight: 20, color: Color.meta, marginTop: 28 },
});
