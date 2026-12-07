/**
 * Slim banner under the status bar, on every screen (mounted once in the root layout):
 *  • offline: "You're offline · changes will sync when you're back"
 *  • back:    "Back online" with a green tick for 2 s, then it slides away.
 * Unknown connection (isInternetReachable null) never shows it.
 */
import { StyleSheet, Text, View } from 'react-native';
import Animated, { FadeInUp, FadeOutUp } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/brand/icons';
import { Color, Font } from '@/constants/brand';
import { useNetBanner } from '@/lib/net';

export function OfflineBanner() {
  const state = useNetBanner();
  const insets = useSafeAreaInsets();
  if (!state) return null;
  const online = state === 'back';
  return (
    <View pointerEvents="none" style={[styles.host, { top: insets.top + 4 }]}>
      <Animated.View
        key={online ? 'back' : 'off'}
        entering={FadeInUp.duration(250)}
        exiting={FadeOutUp.duration(250)}
        accessibilityRole="alert"
        accessibilityLiveRegion="polite"
        style={[styles.bar, online && styles.barBack]}>
        <Icon name={online ? 'check' : 'clock'} size={16} strokeWidth={2.2} color={online ? Color.green : Color.text2} />
        <Text style={styles.text} numberOfLines={2}>
          {online ? 'Back online' : 'You’re offline · changes will sync when you’re back'}
        </Text>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  host: { position: 'absolute', left: 12, right: 12, zIndex: 80, alignItems: 'center' },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 36,
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 18,
    backgroundColor: Color.control,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.12)',
    maxWidth: '100%',
  },
  barBack: { borderColor: Color.green + '66' },
  text: { flexShrink: 1, fontFamily: Font.semibold, fontSize: 14, lineHeight: 18, color: Color.white },
});
