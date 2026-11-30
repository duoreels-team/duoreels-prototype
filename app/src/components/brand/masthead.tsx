/**
 * One masthead on every tab (prototype mast(), 2c64f23): a 64 pt row under the status
 * bar with the big Big Shoulders title (40 pt caps) on the left and the Messages button
 * on the right (violet dot when something is unread). In the editor view everything
 * violet turns blue and a small EDITOR tag sits after the title (2c6a4bd). It stays fixed; once you scroll it
 * turns into the soft top blur (.fixedtop.glass).
 * web: a laptop button left of Messages that opens "Work on a computer" (editor home, 5abbea3).
 */
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { useAnimatedStyle, withTiming, type SharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { IconButton, Tag } from '@/components/brand/bits';
import { WebSheet } from '@/components/editor/web-sheet';
import { Color, Font, themed } from '@/constants/brand';
import { useOverlay } from '@/providers/overlay-provider';
import { useProjects } from '@/providers/projects-provider';
import { useViewRole } from '@/providers/view-role';

export const MAST = 64;

export function Masthead({ title, glass, right, web }: { title?: string; glass: SharedValue<number>; right?: ReactNode; web?: boolean }) {
  const { openSheet } = useOverlay();
  const insets = useSafeAreaInsets();
  const { activity, projects } = useProjects();
  const { role } = useViewRole();
  const unread = activity.some((a) => a.unread) || projects.some((p) => p.unread_messages > 0);
  const glassStyle = useAnimatedStyle(() => ({ opacity: withTiming(glass.get(), { duration: 300 }) }));
  return (
    <View style={[styles.fixedTop, { paddingTop: insets.top }]}>
      <Animated.View style={[StyleSheet.absoluteFill, { bottom: -32 }, glassStyle]} pointerEvents="none">
        <BlurView intensity={40} tint="dark" style={StyleSheet.absoluteFill} />
        <LinearGradient colors={['rgba(12,12,14,0.5)', 'rgba(12,12,14,0)']} style={StyleSheet.absoluteFill} />
      </Animated.View>
      <View style={styles.row}>
        <View style={[styles.flex, styles.titleRow]}>
          {title ? <Text style={styles.title}>{title.toUpperCase()}</Text> : null}
          {/* prototype .roletag: a small blue EDITOR tag after the title in the editor view */}
          {title && role === 'editor' ? <Tag label="Editor" tone="violet" height={20} style={styles.roleTag} /> : null}
        </View>
        {right}
        {web && <IconButton name="laptop" label="Open on a computer" onPress={() => openSheet(<WebSheet />)} />}
        <IconButton name="chat" label="Messages" onPress={() => router.push('/activity')}>
          {unread && <View style={styles.dot} />}
        </IconButton>
      </View>
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  fixedTop: { position: 'absolute', top: 0, left: 0, right: 0, zIndex: 20 },
  row: { height: MAST, flexDirection: 'row', alignItems: 'center', paddingLeft: 16, paddingRight: 10 },
  flex: { flex: 1, minWidth: 0 },
  titleRow: { flexDirection: 'row', alignItems: 'center' },
  roleTag: { marginLeft: 10 },
  title: { fontFamily: Font.display, fontSize: 40, lineHeight: 42, paddingTop: 4, letterSpacing: 0.2, color: Color.white },
  dot: { position: 'absolute', top: 9, right: 9, width: 8, height: 8, borderRadius: 4, backgroundColor: Color.violet },
}));
