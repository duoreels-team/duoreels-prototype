/**
 * Home (prototype V.home, 2c64f23): DUOREELS masthead + Messages, stripes, slanted
 * "+ New project", In progress as two blocks (needs you · with editors), Marketplace
 * row, Done rail.
 */
import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useMemo, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Animated, { Easing, Keyframe, useSharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AvatarStack, Cover34, IconButton, Section, SlantButton, Tag } from '@/components/brand/bits';
import { MAST, Masthead } from '@/components/brand/masthead';
import { Icon, type IconName } from '@/components/brand/icons';
import { MainButton } from '@/components/brand/ui';
import { EditorHome } from '@/components/editor/editor-home';
import { WebProjects } from '@/components/web/web-projects';
import { StripeHeader } from '@/components/brand/stripe-header';
import { useViewRole } from '@/providers/view-role';
import { ProjectSheet } from '@/components/home/project-sheet';
import { Color, Font, Space, Type } from '@/constants/brand';
import { doneDate, homeOrder, metaLine, needsYou, tagFor, type Project } from '@/lib/projects';
import { useOverlay } from '@/providers/overlay-provider';
import { useProjects, useSideProjects } from '@/providers/projects-provider';
import { usePullRefresh } from '@/components/brand/pull-refresh';

const ease = Easing.bezier(0.2, 0.8, 0.2, 1);

/** .stag: each card slides in from the lower left, 40 ms apart. */
const slideIn = (i: number) =>
  new Keyframe({
    0: { opacity: 0, transform: [{ translateX: -44 }, { translateY: 20 }] },
    100: { opacity: 1, transform: [{ translateX: 0 }, { translateY: 0 }], easing: ease },
  })
    .duration(550)
    .delay(i * 40);

const openProject = (id: string) => router.push(`/project/${id}`);

export default function HomeTab() {
  const { role } = useViewRole();
  const { width } = useWindowDimensions();
  if (role === 'editor' && Platform.OS === 'web' && width >= 1000) return <WebProjects />;
  return role === 'editor' ? <EditorHome /> : <HomeScreen />;
}

function HomeScreen() {
  const insets = useSafeAreaInsets();
  // Done rail: 3 cards across with the 4th peeking (prototype .rail, 112 pt on a 390 phone).
  const { width: screenW } = useWindowDimensions();
  const railW = Math.floor((screenW - Space.screenEdge - 2 * 10 - 26) / 3);
  const { status, error, reload, update, removeLater } = useProjects();
  const projects = useSideProjects('creator');
  const { openSheet, closeSheet, toast } = useOverlay();
  const [retrying, setRetrying] = useState(false);

  const glass = useSharedValue(0);

  const { prog, mine, rest, done } = useMemo(() => {
    const inProgress = projects.filter((p) => p.status === 'in_progress');
    return {
      prog: inProgress,
      mine: inProgress.filter(needsYou).sort((a, b) => homeOrder(a) - homeOrder(b)),
      rest: inProgress.filter((p) => !needsYou(p)),
      done: projects.filter((p) => p.status === 'done'),
    };
  }, [projects]);

  const more = (p: Project) =>
    openSheet(<ProjectSheet project={p} actions={{ close: closeSheet, open: openSheet, toast, update, removeLater }} />);

  const top = insets.top + MAST;
  const refresh = usePullRefresh(reload, top);

  return (
    <View style={styles.screen}>
      <StatusBar style="light" />

      {status === 'ready' ? (
        <ScrollView
          style={styles.flex}
          refreshControl={refresh}
          contentContainerStyle={{ paddingTop: top, paddingBottom: 110 }}
          scrollEventThrottle={16}
          onScroll={(e) => {
            const on = e.nativeEvent.contentOffset.y > 6 ? 1 : 0;
            if (glass.get() !== on) glass.set(on);
          }}>
          <StripeHeader />
          <View style={styles.pad}>
            <SlantButton label="New project" icon="plus" onPress={() => router.push('/new-project')} />

            {/* New account: no projects yet. Three plain steps instead of empty sections. */}
            {projects.length === 0 && (
              <>
                <Section title="Your first project" style={{ marginTop: 24 }} />
                <View style={styles.list}>
                  {FIRST_STEPS.map(([icon, title, sub, go], i) => (
                    <Pressable
                      key={title}
                      accessibilityRole="button"
                      onPress={() => (go === 'market' ? router.navigate('/market') : router.push('/new-project'))}
                      style={({ pressed }) => [styles.row, i > 0 && styles.rowLine, pressed && styles.rowPressed]}>
                      <Icon name={icon} size={20} color={Color.white} />
                      <View style={styles.flex}>
                        <Text style={styles.wrowTitle}>{title}</Text>
                        <Text style={styles.meta}>{sub}</Text>
                      </View>
                      <Icon name="chev" size={18} />
                    </Pressable>
                  ))}
                </View>
              </>
            )}

            {projects.length > 0 && (
            <>
            <Section title={`In progress · ${prog.length}`} action="See all ›" onAction={() => router.push({ pathname: '/all', params: { status: 'progress' } })} style={{ marginTop: 24 }} />

            {/* Block 1: the ones that need you, with their slanted tag. */}
            {mine.length > 0 && (
              <View style={styles.list}>
                {mine.map((p, i) => (
                  <Animated.View key={p.id} entering={slideIn(i)}>
                    <PRow project={p} first={i === 0} tag onPress={() => openProject(p.id)} onMore={() => more(p)} />
                  </Animated.View>
                ))}
              </View>
            )}

            {/* Block 2: with your editors, then "See all". */}
            <View style={[styles.list, { marginTop: mine.length ? 12 : 0 }]}>
              {rest.map((p, i) => (
                <Animated.View key={p.id} entering={slideIn(mine.length + i)}>
                  <PRow project={p} first={i === 0} onPress={() => openProject(p.id)} onMore={() => more(p)} />
                </Animated.View>
              ))}
              <Pressable
                accessibilityRole="button"
                onPress={() => router.push({ pathname: '/all', params: { status: 'progress' } })}
                style={({ pressed }) => [styles.row, styles.seeAll, rest.length > 0 && styles.rowLine, pressed && styles.rowPressed]}>
                <Text style={styles.lab}>See all {prog.length} in progress</Text>
                <Icon name="chev" size={16} />
              </Pressable>
            </View>

            <Pressable
              accessibilityRole="button"
              onPress={() => router.navigate('/market')}
              style={({ pressed }) => [styles.row, styles.card, { marginTop: 16 }, pressed && styles.rowPressedCard]}>
              <Icon name="bag" size={20} color={Color.text2} />
              <Text style={[styles.lab, styles.flex]}>Need an editor? Find one in Marketplace</Text>
              <Icon name="chev" size={18} />
            </Pressable>
            </>
            )}

{done.length > 0 && (
            <>
                        <Section title={`Done · ${done.length}`} action="See all ›" onAction={() => router.push({ pathname: '/all', params: { status: 'done' } })} />
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.rail} contentContainerStyle={styles.railContent}>
              {done.map((p) => (
                <Pressable key={p.id} accessibilityRole="button" accessibilityLabel={p.name} onPress={() => openProject(p.id)} style={{ width: railW }}>
                  <Cover34 project={p} width={railW} radius={10} />
                  <Text style={[styles.lab, { marginTop: 7 }]} numberOfLines={1}>
                    {p.name}
                  </Text>
                  <Text style={styles.meta} numberOfLines={1}>
                    {doneDate(p)}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
            </>
            )}
          </View>
        </ScrollView>
      ) : status === 'loading' ? (
        <View style={styles.centre}>
          <ActivityIndicator color={Color.violet} />
        </View>
      ) : (
        <View style={styles.centre}>
          <Text style={styles.message}>{error}</Text>
          <MainButton
            label="Try again"
            loading={retrying}
            onPress={async () => {
              setRetrying(true);
              await reload();
              setRetrying(false);
            }}
            style={{ alignSelf: 'stretch' }}
          />
        </View>
      )}

      <Masthead title="Duoreels" glass={glass} />
    </View>
  );
}

/* ---------- one project row (.row.wrow): 48 pt cover with the time, title, meta, tag ---------- */

function PRow({ project: p, first, tag, onPress, onMore }: { project: Project; first: boolean; tag?: boolean; onPress: () => void; onMore: () => void }) {
  const [label, tone] = tagFor(p);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${p.name}, ${metaLine(p)}${tag ? `, ${label.toLowerCase()}` : ''}`}
      onPress={onPress}
      style={({ pressed }) => [styles.row, !first && styles.rowLine, pressed && styles.rowPressed]}>
      <Cover34 project={p} width={48} radius={6} small />
      <View style={styles.flex}>
        <Text style={styles.wrowTitle} numberOfLines={1}>
          {p.name}
        </Text>
        <Text style={[styles.meta, { marginTop: 2 }]} numberOfLines={1}>
          {metaLine(p)}
        </Text>
        {tag && <Tag label={label} tone={tone} height={24} style={{ marginTop: 6, alignSelf: 'flex-start' }} />}
      </View>
      {p.editor_keys.length > 0 && <AvatarStack keys={p.editor_keys} />}
      <IconButton name="more" label="More" size={20} color={Color.text2} width={30} onPress={onMore} style={{ marginRight: -6 }} />
    </Pressable>
  );
}

/** Home with no projects: icon, title, line, where it goes. */
const FIRST_STEPS: [IconName, string, string, 'new' | 'market'][] = [
  ['plus', 'Start a project', 'Name it, add a brief and a due date', 'new'],
  ['upload', 'Upload your footage', 'Clips from your phone, or a link', 'new'],
  ['people', 'Invite an editor', 'Send a link, or find one in Marketplace', 'market'],
];

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: Color.black,
  },
  flex: {
    flex: 1,
    minWidth: 0,
  },
  pad: {
    paddingHorizontal: Space.screenEdge,
  },
  meta: {
    fontFamily: Font.regular,
    fontSize: 14,
    lineHeight: 20,
    color: Color.meta,
  },
  lab: {
    ...Type.label,
    color: Color.white,
  },
  list: {
    backgroundColor: Color.surface,
    borderRadius: 12,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
  },
  card: {
    backgroundColor: Color.surface,
    borderRadius: 12,
  },
  rowLine: {
    borderTopWidth: 1,
    borderTopColor: '#2A2A2E',
  },
  rowPressed: {
    backgroundColor: '#26262A',
  },
  rowPressedCard: {
    backgroundColor: '#26262A',
    transform: [{ scale: 0.99 }],
  },
  seeAll: {
    justifyContent: 'center',
    gap: 4,
  },
  wrowTitle: {
    fontFamily: Font.semibold,
    fontSize: 15,
    lineHeight: 20,
    color: Color.white,
  },
  rail: {
    marginHorizontal: -Space.screenEdge,
  },
  railContent: {
    paddingHorizontal: Space.screenEdge,
    gap: 10,
  },
  centre: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: Space.screenEdge,
    gap: Space.groups,
  },
  message: {
    ...Type.body,
    color: Color.text2,
    textAlign: 'center',
  },
});
