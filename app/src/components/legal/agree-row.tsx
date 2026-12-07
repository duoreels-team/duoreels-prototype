/**
 * "I agree to the Terms of Service and Privacy Policy" (Welcome, Sign in with email).
 * 24 pt rounded checkbox: violet + check when ticked. Both titles open the in-app pages.
 * The tick is shared between the two screens (lib/terms useAgreedTick).
 * ref.nudge(): a short shake + light tap, for a sign-in button pressed before ticking.
 */
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useImperativeHandle, type Ref } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSequence, withTiming } from 'react-native-reanimated';

import { Icon } from '@/components/brand/icons';
import { Color, Font, MinTap, themed } from '@/constants/brand';
import { useAgreedTick } from '@/lib/terms';

export type AgreeRowHandle = { nudge: () => void };

export function AgreeRow({ ref, center }: { ref?: Ref<AgreeRowHandle>; center?: boolean }) {
  const [agreed, setAgreed] = useAgreedTick();
  const x = useSharedValue(0);
  const shake = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));

  useImperativeHandle(ref, () => ({
    nudge() {
      x.value = withSequence(
        withTiming(-8, { duration: 50 }),
        withTiming(8, { duration: 70 }),
        withTiming(-6, { duration: 70 }),
        withTiming(4, { duration: 60 }),
        withTiming(0, { duration: 50 }),
      );
      if (Platform.OS !== 'web') Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    },
  }));

  return (
    <Animated.View style={shake}>
      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked: agreed }}
        accessibilityLabel="I agree to the Terms of Service and Privacy Policy"
        onPress={() => setAgreed(!agreed)}
        style={[styles.row, center && styles.center]}>
        <View style={[styles.box, agreed && styles.boxOn]}>
          {agreed && <Icon name="check" size={16} strokeWidth={2.6} color={Color.black} />}
        </View>
        <Text style={[styles.text, center ? styles.shrink : styles.fill]}>
          I agree to the{' '}
          <Text style={styles.link} accessibilityRole="link" onPress={() => router.push('/legal/terms')}>
            Terms of Service
          </Text>{' '}
          and{' '}
          <Text style={styles.link} accessibilityRole="link" onPress={() => router.push('/legal/privacy')}>
            Privacy Policy
          </Text>
        </Text>
      </Pressable>
    </Animated.View>
  );
}

const styles = themed(() => StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: MinTap },
  center: { justifyContent: 'center' },
  box: {
    width: 24,
    height: 24,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: Color.meta,
    alignItems: 'center',
    justifyContent: 'center',
  },
  boxOn: { backgroundColor: Color.violet, borderColor: Color.violet },
  text: { fontFamily: Font.regular, fontSize: 14, lineHeight: 20, color: Color.text2 },
  fill: { flex: 1 },
  shrink: { flexShrink: 1 },
  link: { fontFamily: Font.semibold, color: Color.violet },
}));
