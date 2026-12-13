/**
 * Web only (web.html). Phones and the native app: children unchanged.
 *  • Signed out (720 px and up): the brand photo wall fills the page and log-in opens in a
 *    frosted pop-up, like most web apps.
 *  • Signed in: WebShell (inside the signed-in screens, so it knows Creator / Editor).
 *    The web has Projects only; Marketplace, Messages and Me live in the iPhone app.
 *      – 1000 px and up: sidebar (DUOREELS + role tag, Projects, "In the app" links, account).
 *      – narrower (tablet, phone browser): a top bar instead, no tab bar.
 *    The Projects page uses the whole width; other screens sit in a 520 px column.
 *  • Set up / Terms pages before the app: a centred column.
 */
import { LinearGradient } from 'expo-linear-gradient';
import { router, usePathname } from 'expo-router';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { Linking, Platform, Pressable, StyleSheet, Text, useWindowDimensions, View, type ViewStyle } from 'react-native';

import { LogoMark } from '@/components/brand/logo-mark';
import { PhotoWall } from '@/components/brand/photo-wall';
import { Color, Font } from '@/constants/brand';
import { useAuth } from '@/providers/auth-provider';
import { useViewRole } from '@/providers/view-role';

export const WIDE = 1000;
export const SIDEBAR_W = 232;
// What lives in the app for each side (like the phone's tabs: creators shop the Marketplace,
// editors run their page and get paid).
const IN_APP = { creator: ['Marketplace', 'Messages', 'Me'], editor: ['My page', 'Messages', 'Payouts', 'Me'] } as const;
const inApp = (role: string) => (role === 'editor' ? IN_APP.editor : IN_APP.creator);
const glass = { backdropFilter: 'blur(30px) saturate(180%)', WebkitBackdropFilter: 'blur(30px) saturate(180%)' } as unknown as ViewStyle;

export function WebFrame({ children }: { children: ReactNode }) {
  const { width } = useWindowDimensions();
  const { session } = useAuth();
  const path = usePathname();
  if (Platform.OS !== 'web' || width < 720) return <>{children}</>;
  if (!session) return <SignedOut>{children}</SignedOut>;
  // Before the app (set up your profile, Terms): one centred column. The app itself: WebShell.
  if (path === '/setup-profile' || path.startsWith('/legal') || path === '/auth-callback')
    return (
      <View style={styles.centreCol}>
        <View style={styles.column}>{children}</View>
      </View>
    );
  return <>{children}</>;
}

/** "Marketplace lives in the app": open it from anywhere on the web. */
const AppOnlyCtx = createContext<(what: string) => void>(() => {});
export const useAppOnly = () => useContext(AppOnlyCtx);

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
        <View style={[styles.modal, glass, { height: Math.min(660, height - 120) }]}>{children}</View>
      </View>
    </View>
  );
}

export function WebShell({ children }: { children: ReactNode }) {
  const { width } = useWindowDimensions();
  const [appOnly, setAppOnly] = useState<string | null>(null);
  const path = usePathname();
  const { role } = useViewRole();
  // Each side has its own screens (creator: /project/…, editor: /ed-…). Switching side, or
  // landing on the other side's screen, goes back to that side's Projects.
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const editorScreen = /^\/ed-(project|proj|brief|done|all)\b/.test(path);
    const creatorScreen = /^\/project\//.test(path);
    if ((role === 'creator' && editorScreen) || (role === 'editor' && creatorScreen)) router.replace('/');
  }, [role, path]);
  if (Platform.OS !== 'web') return <>{children}</>;
  const wide = width >= WIDE;
  // Projects grid and the review screens (video + timeline) use the whole width, like CapCut /
  // Frame.io on a computer; everything else sits in a phone-width column.
  const fullWidth = path === '/' || path === '' || /^\/(project|ed-project)\/[^/]+\/?$/.test(path);
  const body = <View style={fullWidth || width < 720 ? styles.full : styles.column}>{children}</View>;
  return (
    <AppOnlyCtx.Provider value={setAppOnly}>
      <View style={[styles.shell, !wide && { flexDirection: 'column' }]}>
        {wide ? <Sidebar onApp={setAppOnly} /> : <TopBar onApp={setAppOnly} />}
        <View style={styles.main}>{body}</View>
        {appOnly && <AppOnlyModal what={appOnly} onClose={() => setAppOnly(null)} />}
      </View>
    </AppOnlyCtx.Provider>
  );
}

function RoleTag() {
  const { role, roles, setRole } = useViewRole();
  const both = roles.length > 1;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={both ? `${role === 'editor' ? 'Editor' : 'Creator'} view. Switch view` : undefined}
      disabled={!both}
      onPress={() => {
        setRole(role === 'editor' ? 'creator' : 'editor');
        router.replace('/');
      }}
      style={[styles.rtag, { backgroundColor: Color.violet }]}>
      <Text style={styles.rtagText}>{role === 'editor' ? 'Editor' : 'Creator'}{both ? ' ⇄' : ''}</Text>
    </Pressable>
  );
}

function Sidebar({ onApp }: { onApp: (w: string) => void }) {
  const { profile, session, signOut } = useAuth();
  const { role } = useViewRole();
  const name = profile?.name || session?.user?.email || 'You';
  return (
    <View style={styles.side}>
      <View style={styles.sideLogo}>
        <Text style={styles.sideWord}>DUOREELS</Text>
        <RoleTag />
      </View>
      <Pressable accessibilityRole="link" onPress={() => router.navigate('/')} style={[styles.navItem, styles.navOn]}>
        <Text style={styles.navText}>Projects</Text>
      </Pressable>
      <Text style={styles.sideSec}>IN THE APP</Text>
      {inApp(role).map((w) => (
        <Pressable key={w} accessibilityRole="button" onPress={() => onApp(w)} style={styles.navItem}>
          <Text style={styles.navText}>{w}</Text>
          <Text style={styles.arrow}>↗</Text>
        </Pressable>
      ))}
      <View style={styles.sideFoot}>
        <View style={[styles.av, { backgroundColor: Color.violet }]}>
          <Text style={styles.avText}>{name.slice(0, 1).toUpperCase()}</Text>
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.footName} numberOfLines={1}>{name}</Text>
          <Text style={styles.footMeta}>Same account as the app</Text>
        </View>
      </View>
      <Pressable accessibilityRole="button" onPress={signOut} style={styles.signOut}>
        <Text style={styles.signOutText}>Sign out</Text>
      </Pressable>
    </View>
  );
}

function TopBar({ onApp }: { onApp: (w: string) => void }) {
  const { signOut } = useAuth();
  const { role } = useViewRole();
  const [menu, setMenu] = useState(false);
  return (
    <View style={styles.top}>
      <Pressable accessibilityRole="link" onPress={() => router.navigate('/')} style={styles.topLogo}>
        <LogoMark size={22} />
        <Text style={styles.topWord}>DUOREELS</Text>
      </Pressable>
      <RoleTag />
      <View style={{ flex: 1 }} />
      <Pressable accessibilityRole="button" accessibilityLabel="Menu" onPress={() => setMenu((m) => !m)} style={styles.menuBtn}>
        <Text style={styles.menuText}>{menu ? 'Close' : 'Menu'}</Text>
      </Pressable>
      {menu && (
        <View style={[styles.menu, glass]}>
          <Pressable accessibilityRole="link" onPress={() => { setMenu(false); router.navigate('/'); }} style={styles.navItem}>
            <Text style={styles.navText}>Projects</Text>
          </Pressable>
          <Text style={styles.sideSec}>IN THE APP</Text>
          {inApp(role).map((w) => (
            <Pressable key={w} accessibilityRole="button" onPress={() => { setMenu(false); onApp(w); }} style={styles.navItem}>
              <Text style={styles.navText}>{w}</Text>
              <Text style={styles.arrow}>↗</Text>
            </Pressable>
          ))}
          <Pressable accessibilityRole="button" onPress={signOut} style={[styles.navItem, { marginTop: 8 }]}>
            <Text style={[styles.navText, { color: Color.meta }]}>Sign out</Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}

function AppOnlyModal({ what, onClose }: { what: string; onClose: () => void }) {
  return (
    <Pressable style={styles.scrim} onPress={onClose}>
      <Pressable style={[styles.modal, glass, styles.appModal]} onPress={() => {}}>
        <AppOnlyBody what={what} onClose={onClose} />
      </Pressable>
    </Pressable>
  );
}

function AppOnlyBody({ what, onClose }: { what: string; onClose?: () => void }) {
  return (
    <>
      <Text style={styles.mTitle}>{what} {/s$/.test(what) ? "live" : "lives"} in the app</Text>
      <Text style={styles.mBody}>
        The web has Projects only, for big-screen work. Open Duoreels on your iPhone for {what === 'Me' ? 'your profile and settings' : what === 'My page' ? 'your editor page and packages' : what === 'Payouts' ? 'your earnings and payouts' : what.toLowerCase()}. You’re signed in with the same account on both.
      </Text>
      <Pressable accessibilityRole="link" onPress={() => Linking.openURL('https://duoreels.app/#download')} style={[styles.mMain, { backgroundColor: Color.violet }]}>
        <Text style={styles.mMainText}>GET THE IPHONE APP</Text>
      </Pressable>
      <Pressable accessibilityRole="button" onPress={onClose ?? (() => router.navigate('/'))} style={styles.mSec}>
        <Text style={styles.mSecText}>{onClose ? 'Got it' : 'Back to Projects'}</Text>
      </Pressable>
    </>
  );
}

/** A tab that the web doesn't have (Marketplace, Me): the same card, as a page. */
export function AppOnlyPage({ what }: { what: string }) {
  return (
    <View style={styles.appPage}>
      <View style={[styles.modal, styles.appModal, { maxWidth: '92%' }]}>
        <AppOnlyBody what={what} />
      </View>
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
  column: { flex: 1, width: '100%', maxWidth: 720, borderLeftWidth: 1, borderRightWidth: 1, borderColor: '#1E1E22' },
  shell: { flex: 1, flexDirection: 'row', backgroundColor: Color.black },
  side: { width: 232, borderRightWidth: 1, borderRightColor: '#1E1E22', backgroundColor: '#050506', paddingTop: 22, paddingHorizontal: 14, paddingBottom: 16 },
  sideLogo: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 8, paddingBottom: 22 },
  sideWord: { fontFamily: Font.display, fontSize: 30, lineHeight: 34, paddingTop: 2, letterSpacing: 0.6, color: Color.white },
  rtag: { height: 22, paddingHorizontal: 9, justifyContent: 'center', transform: [{ skewX: '-14deg' }] },
  rtagText: { fontFamily: Font.display, fontSize: 13, color: Color.black, letterSpacing: 0.4 },
  navItem: { height: 40, borderRadius: 10, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  navOn: { backgroundColor: Color.surface },
  navText: { fontFamily: Font.semibold, fontSize: 15, color: Color.white },
  arrow: { fontFamily: Font.regular, fontSize: 13, color: Color.meta },
  sideSec: { fontFamily: Font.mono, fontSize: 12, letterSpacing: 2, color: Color.meta, marginTop: 24, marginBottom: 8, paddingHorizontal: 12 },
  sideFoot: { marginTop: 'auto', flexDirection: 'row', alignItems: 'center', gap: 10, paddingTop: 16, borderTopWidth: 1, borderTopColor: '#1E1E22', paddingHorizontal: 6 },
  av: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  avText: { fontFamily: Font.bold, fontSize: 15, color: Color.white },
  footName: { fontFamily: Font.semibold, fontSize: 14, color: Color.white },
  footMeta: { fontFamily: Font.regular, fontSize: 12, color: Color.meta },
  signOut: { marginTop: 10, paddingHorizontal: 6, paddingVertical: 6 },
  signOutText: { fontFamily: Font.mono, fontSize: 12, color: Color.meta },
  main: { flex: 1, alignItems: 'center' },
  top: { height: 60, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, borderBottomWidth: 1, borderBottomColor: '#1E1E22', backgroundColor: '#050506', zIndex: 10 },
  topLogo: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  topWord: { fontFamily: Font.display, fontSize: 24, lineHeight: 28, paddingTop: 2, letterSpacing: 0.5, color: Color.white },
  menuBtn: { height: 36, paddingHorizontal: 14, borderRadius: 999, backgroundColor: Color.control, justifyContent: 'center' },
  menuText: { fontFamily: Font.semibold, fontSize: 14, color: Color.white },
  menu: { position: 'absolute', top: 56, right: 12, width: 240, padding: 10, borderRadius: 16, backgroundColor: 'rgba(36,36,40,0.92)', borderWidth: 0.5, borderColor: 'rgba(255,255,255,0.12)' },
  appPage: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: Color.black },
  full: { flex: 1, width: '100%' },
  scrim: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.55)', alignItems: 'center', justifyContent: 'center' },
  appModal: { padding: 26, gap: 10 },
  mTitle: { fontFamily: Font.bold, fontSize: 20, color: Color.white, textAlign: 'center' },
  mBody: { fontFamily: Font.regular, fontSize: 14, lineHeight: 20, color: Color.meta, textAlign: 'center' },
  mMain: { height: 48, borderRadius: 999, alignItems: 'center', justifyContent: 'center', marginTop: 12 },
  mMainText: { fontFamily: Font.display, fontSize: 20, color: Color.black, letterSpacing: 0.6 },
  mSec: { height: 44, borderRadius: 999, backgroundColor: Color.control, alignItems: 'center', justifyContent: 'center' },
  mSecText: { fontFamily: Font.semibold, fontSize: 15, color: Color.white },
});
