/**
 * Web only, wide screens: the app runs in a 460 px pane on the right, with a brand
 * panel on the left (the Frame.io / Figma pattern for a mobile-first web app).
 * On phones and in the native app this renders the children unchanged.
 */
import { LinearGradient } from 'expo-linear-gradient';
import type { ReactNode } from 'react';
import { Linking, Platform, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { LogoMark } from '@/components/brand/logo-mark';
import { PhotoWall } from '@/components/brand/photo-wall';
import { Color, Font } from '@/constants/brand';

const PANE = 460;
const BREAKPOINT = 900;

export function WebFrame({ children }: { children: ReactNode }) {
  const { width } = useWindowDimensions();
  if (Platform.OS !== 'web' || width < BREAKPOINT) return <>{children}</>;

  return (
    <View style={styles.row}>
      <View style={styles.brand}>
        <PhotoWall variant="welcome" style={styles.wall} />
        <LinearGradient
          pointerEvents="none"
          colors={['rgba(0,0,0,0.55)', 'rgba(0,0,0,0.82)', '#000000']}
          locations={[0, 0.6, 1]}
          style={StyleSheet.absoluteFill}
        />
        <View style={styles.brandInner}>
          <View style={styles.logoRow}>
            <LogoMark size={34} />
            <Text style={styles.word}>DUOREELS</Text>
          </View>
          <Text style={styles.head}>{'SHOW YOUR EDITOR\nEXACTLY WHAT\nTO CHANGE.'}</Text>
          <Text style={styles.line}>
            Projects, notes and new versions on a big screen. Same account as the iPhone app.
          </Text>
          <View style={styles.links}>
            <WebLink label="Get the iPhone app" url="https://duoreels.app/#download" strong />
            <WebLink label="duoreels.app" url="https://duoreels.app" />
          </View>
        </View>
      </View>
      <View style={styles.pane}>{children}</View>
    </View>
  );
}

function WebLink({ label, url, strong }: { label: string; url: string; strong?: boolean }) {
  return (
    <Pressable accessibilityRole="link" onPress={() => Linking.openURL(url)} style={[styles.link, strong && styles.linkStrong]}>
      <Text style={[styles.linkText, strong && styles.linkTextStrong]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flex: 1, flexDirection: 'row', backgroundColor: Color.black },
  brand: { flex: 1, overflow: 'hidden', justifyContent: 'flex-end' },
  wall: { left: 0, right: 0, top: -120, height: 1200 },
  brandInner: { padding: 56, gap: 22, maxWidth: 720 },
  logoRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  word: { fontFamily: Font.display, fontSize: 34, lineHeight: 40, paddingTop: 2, letterSpacing: 0.7, color: Color.white },
  head: { fontFamily: Font.display, fontSize: 72, lineHeight: 74, paddingTop: 4, letterSpacing: 0.5, color: Color.white },
  line: { fontFamily: Font.regular, fontSize: 18, lineHeight: 26, color: Color.text2, maxWidth: 460 },
  links: { flexDirection: 'row', gap: 12, marginTop: 6 },
  link: { height: 44, paddingHorizontal: 18, borderRadius: 999, backgroundColor: Color.control, alignItems: 'center', justifyContent: 'center' },
  linkStrong: { backgroundColor: Color.brandViolet },
  linkText: { fontFamily: Font.semibold, fontSize: 15, color: Color.white },
  linkTextStrong: { color: Color.black },
  pane: { width: PANE, borderLeftWidth: 1, borderLeftColor: '#1E1E22', backgroundColor: Color.black, overflow: 'hidden' },
});
