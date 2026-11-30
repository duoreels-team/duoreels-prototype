/**
 * One masthead on every tab (prototype mast(), 2c64f23): a 64 pt row under the status
 * bar with the big Big Shoulders title (40 pt caps) on the left and the Messages button
 * on the right (violet dot when something is unread). It stays fixed; once you scroll it
 * turns into the soft top blur (.fixedtop.glass).
 */
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { useAnimatedStyle, withTiming, type SharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { IconButton } from '@/components/brand/bits';
import { Color, Font } from '@/constants/brand';
import { useProjects } from '@/providers/projects-provider';

export const MAST = 64;

export function Masthead({ title, glass, right }: { title?: string; glass: SharedValue<number>; right?: ReactNode }) {
  const insets = useSafeAreaInsets();
  const { activity, projects } = useProjects();
  const unread = activity.some((a) => a.unread) || projects.some((p) => p.unread_messages > 0);
  const glassStyle = useAnimatedStyle(() => ({ opacity: withTiming(glass.get(), { duration: 300 }) }));
  return (
    <View style={[styles.fixedTop, { paddingTop: insets.top }]}>
      <Animated.View style={[StyleSheet.absoluteFill, { bottom: -32 }, glassStyle]} pointerEvents="none">
        <BlurView intensity={40} tint="dark" style={StyleSheet.absoluteFill} />
        <LinearGradient colors={['rgba(12,12,14,0.5)', 'rgba(12,12,14,0)']} style={StyleSheet.absoluteFill} />
      </Animated.View>
      <View style={styles.row}>
        <View style={styles.flex}>{title ? <Text style={styles.title}>{title.toUpperCase()}</Text> : null}</View>
        {right}
        <IconButton name="chat" label="Messages" onPress={() => router.push('/activity')}>
          {unread && <View style={styles.dot} />}
        </IconButton>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  fixedTop: { position: 'absolute', top: 0, left: 0, right: 0, zIndex: 20 },
  row: { height: MAST, flexDirection: 'row', alignItems: 'center', paddingLeft: 16, paddingRight: 10 },
  flex: { flex: 1, minWidth: 0 },
  title: { fontFamily: Font.display, fontSize: 40, lineHeight: 42, paddingTop: 4, letterSpacing: 0.2, color: Color.white },
  dot: { position: 'absolute', top: 9, right: 9, width: 8, height: 8, borderRadius: 4, backgroundColor: Color.violet },
});
