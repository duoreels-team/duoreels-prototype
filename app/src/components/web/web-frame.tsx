/**
 * Web only. Follows the editor web design (web.html):
 *  • Signed out: the brand photo wall fills the page and log-in opens in a frosted
 *    pop-up (.modal: 440 wide, 22 px corners, blur), like most web apps.
 *  • Signed in, wide screen: web.html sidebar (DUOREELS + Editor tag, Projects,
 *    "In the app" links, account at the bottom); the app runs in the main area.
 *  • Phones and the native app: children unchanged.
 */
import { LinearGradient } from 'expo-linear-gradient';
import { router, usePathname } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Linking, Platform, Pressable, StyleSheet, Text, useWindowDimensions, View, type ViewStyle } from 'react-native';

import { LogoMark } from '@/components/brand/logo-mark';
import { PhotoWall } from '@/components/brand/photo-wall';
import { Color, Font } from '@/constants/brand';
import { useAuth } from '@/providers/auth-provider';

const BLUE = '#3D8BFF';
const glass = { backdropFilter: 'blur(30px) saturate(180%)', WebkitBackdropFilter: 'blur(30px) saturate(180%)' } as unknown as ViewStyle;

export function WebFrame({ children }: { children: ReactNode }) {
  const { width } = useWindowDimensions();
  const { session } = useAuth();
  if (Platform.OS !== 'web' || width < 720) return <>{children}</>;
  if (!session) return <SignedOut>{children}</SignedOut>;
  if (width < 1000) return <View style={styles.centreCol}><View style={styles.column}>{children}</View></View>;
  return <EditorShell>{children}</EditorShell>;
}

function SignedOut({ children }: { children: ReactNode }) {
  const { height } = useWindowDimensions();
  return (
    <View style={styles.page}>
      <PhotoWall variant="welcome" style={styles.wall} />
      <LinearGradient pointerEvents="none" colors={['rgba(0,0,0,0.55)', 'rgba(16,11,25,0.75)', 'rgba(105,41,212,0.45)']} locations={[0, 0.6, 1]} style={StyleSheet.absoluteFill} />
      <View style={styles.topBar}>
        <Pressable accessibilityRole="link" onPress={() => Linking.openURL('https://duoreels.app')} style={styles.logoRow}>
          <LogoMark size={28} />
          <Text style={styles.word}>DUOREELS</Text>
        </Pressable>
        <Pressable accessibilityRole="link" onPress={() => Linking.openURL('https://duoreels.app/#download')} style={styles.pill}>
          <Text style={styles.pillText}>Get the iPhone app</Text>
        </Pressable>
      </View>
      <View style={styles.centre}>
        <View style={[styles.modal, glass, { height: Math.min(500, height - 140) }]}>{children}</View>
      </View>
    </View>
  );
}

function EditorShell({ children }: { children: ReactNode }) {
  const { profile, session, signOut } = useAuth();
  const [appOnly, setAppOnly] = useState<string | null>(null);
  const path = usePathname();
  const fullWidth = path === '/' || path === '';
  const name = profile?.name || session?.user?.email || 'You';
  return (
    <View style={styles.shell}>
      <View style={styles.side}>
        <View style={styles.sideLogo}>
          <Text style={styles.sideWord}>DUOREELS</Text>
          <View style={styles.rtag}><Text style={styles.rtagText}>Editor</Text></View>
        </View>
        <Pressable accessibilityRole="link" onPress={() => router.navigate('/')} style={[styles.navItem, styles.navOn]}>
          <Text style={styles.navText}>Projects</Text>
        </Pressable>
        <Text style={styles.sideSec}>IN THE APP</Text>
        {['Marketplace', 'Messages', 'Payouts'].map((w) => (
          <Pressable key={w} accessibilityRole="button" onPress={() => setAppOnly(w)} style={styles.navItem}>
            <Text style={styles.navText}>{w}</Text>
            <Text style={styles.arrow}>↗</Text>
          </Pressable>
        ))}
        <View style={styles.sideFoot}>
          <View style={styles.av}><Text style={styles.avText}>{name.slice(0, 1).toUpperCase()}</Text></View>
          <View style={{ flex: 1 }}>
            <Text style={styles.footName} numberOfLines={1}>{name}</Text>
            <Text style={styles.footMeta}>Same account as the app</Text>
          </View>
        </View>
        <Pressable accessibilityRole="button" onPress={signOut} style={styles.signOut}>
          <Text style={styles.signOutText}>Sign out</Text>
        </Pressable>
      </View>
      <View style={styles.main}>
        <View style={fullWidth ? styles.full : styles.column}>{children}</View>
      </View>
      {appOnly && (
        <Pressable style={styles.scrim} onPress={() => setAppOnly(null)}>
          <Pressable style={[styles.modal, glass, styles.appModal]} onPress={() => {}}>
            <Text style={styles.mTitle}>{appOnly} lives in the app</Text>
            <Text style={styles.mBody}>The web has Projects only, for big-screen work. Open Duoreels on your iPhone for {appOnly.toLowerCase()}. You’re signed in with the same account on both.</Text>
            <Pressable accessibilityRole="link" onPress={() => Linking.openURL('https://duoreels.app/#download')} style={styles.mMain}>
              <Text style={styles.mMainText}>GET THE IPHONE APP</Text>
            </Pressable>
            <Pressable accessibilityRole="button" onPress={() => setAppOnly(null)} style={styles.mSec}>
              <Text style={styles.mSecText}>Got it</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: Color.black, overflow: 'hidden' },
  wall: { left: 0, right: 0, top: -160, height: 1400 },
  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 32, paddingVertical: 20 },
  logoRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  word: { fontFamily: Font.display, fontSize: 28, lineHeight: 34, paddingTop: 2, letterSpacing: 0.56, color: Color.white },
  pill: { height: 40, paddingHorizontal: 16, borderRadius: 999, backgroundColor: 'rgba(44,44,48,0.85)', alignItems: 'center', justifyContent: 'center' },
  pillText: { fontFamily: Font.semibold, fontSize: 14, color: Color.white },
  centre: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingBottom: 60 },
  modal: { width: 440, borderRadius: 22, overflow: 'hidden', backgroundColor: 'rgba(36,36,40,0.82)', borderWidth: 0.5, borderColor: 'rgba(255,255,255,0.12)' },
  centreCol: { flex: 1, alignItems: 'center', backgroundColor: Color.black },
  column: { flex: 1, width: '100%', maxWidth: 520, borderLeftWidth: 1, borderRightWidth: 1, borderColor: '#1E1E22' },
  shell: { flex: 1, flexDirection: 'row', backgroundColor: Color.black },
  side: { width: 232, borderRightWidth: 1, borderRightColor: '#1E1E22', backgroundColor: '#050506', paddingTop: 22, paddingHorizontal: 14, paddingBottom: 16 },
  sideLogo: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 8, paddingBottom: 22 },
  sideWord: { fontFamily: Font.display, fontSize: 30, lineHeight: 34, paddingTop: 2, letterSpacing: 0.6, color: Color.white },
  rtag: { height: 20, paddingHorizontal: 9, backgroundColor: BLUE, justifyContent: 'center', transform: [{ skewX: '-14deg' }] },
  rtagText: { fontFamily: Font.display, fontSize: 13, color: Color.black, letterSpacing: 0.4 },
  navItem: { height: 40, borderRadius: 10, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  navOn: { backgroundColor: Color.surface },
  navText: { fontFamily: Font.semibold, fontSize: 15, color: Color.white },
  arrow: { fontFamily: Font.regular, fontSize: 13, color: Color.meta },
  sideSec: { fontFamily: Font.mono, fontSize: 12, letterSpacing: 2, color: Color.meta, marginTop: 24, marginBottom: 8, paddingHorizontal: 12 },
  sideFoot: { marginTop: 'auto', flexDirection: 'row', alignItems: 'center', gap: 10, paddingTop: 16, borderTopWidth: 1, borderTopColor: '#1E1E22', paddingHorizontal: 6 },
  av: { width: 34, height: 34, borderRadius: 17, backgroundColor: BLUE, alignItems: 'center', justifyContent: 'center' },
  avText: { fontFamily: Font.bold, fontSize: 15, color: Color.white },
  footName: { fontFamily: Font.semibold, fontSize: 14, color: Color.white },
  footMeta: { fontFamily: Font.regular, fontSize: 12, color: Color.meta },
  signOut: { marginTop: 10, paddingHorizontal: 6, paddingVertical: 6 },
  signOutText: { fontFamily: Font.mono, fontSize: 12, color: Color.meta },
  main: { flex: 1, alignItems: 'center' },
  full: { flex: 1, width: '100%' },
  scrim: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.55)', alignItems: 'center', justifyContent: 'center' },
  appModal: { padding: 26, gap: 10 },
  mTitle: { fontFamily: Font.bold, fontSize: 20, color: Color.white, textAlign: 'center' },
  mBody: { fontFamily: Font.regular, fontSize: 14, lineHeight: 20, color: Color.meta, textAlign: 'center' },
  mMain: { height: 48, borderRadius: 999, backgroundColor: BLUE, alignItems: 'center', justifyContent: 'center', marginTop: 12 },
  mMainText: { fontFamily: Font.display, fontSize: 20, color: Color.black, letterSpacing: 0.6 },
  mSec: { height: 44, borderRadius: 999, backgroundColor: Color.control, alignItems: 'center', justifyContent: 'center' },
  mSecText: { fontFamily: Font.semibold, fontSize: 15, color: Color.white },
});
