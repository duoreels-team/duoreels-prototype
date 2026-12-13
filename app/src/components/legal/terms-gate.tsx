/**
 * Signed in (root layout): first sends a pending "I agree" tick from sign-up (lib/terms), then,
 * if your profile's agreed_terms_version isn't app_config.current_terms_version, shows a
 * blocking sheet once: links to both texts, "I agree", and a quiet "Sign out".
 * Opening a text hides the sheet until you come back (the pages live at /legal/*).
 */
import { router, usePathname } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, Text, View, Pressable } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { MainButton } from '@/components/brand/ui';
import { Color, Font, MinTap, Space, Type, themed } from '@/constants/brand';
import { agreeTerms, loadCurrentTermsVersion, sendPendingAgreement } from '@/lib/terms';
import { useAuth } from '@/providers/auth-provider';

export function TermsGate() {
  const { session, profile, reloadProfile, signOut } = useAuth();
  const userId = session?.user.id;
  const pathname = usePathname();
  const insets = useSafeAreaInsets();
  // Set once the pending tick is sent (or there was none) and the current version is loaded.
  const [loaded, setLoaded] = useState<{ userId: string; current: string | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(false);

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    (async () => {
      const version = await loadCurrentTermsVersion();
      const sent = await sendPendingAgreement(version);
      if (cancelled) return;
      if (sent) await reloadProfile();
      if (cancelled) return;
      setLoaded({ userId, current: version });
    })();
    return () => {
      cancelled = true;
    };
    // reloadProfile changes every render; only a new sign-in should run this again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  const current = loaded && loaded.userId === userId ? loaded.current : null;
  if (!userId || !profile || !current) return null;
  if (profile.agreed_terms_version === current) return null;
  if (pathname.startsWith('/legal')) return null;

  const firstTime = !profile.agreed_terms_version;

  async function agree() {
    if (busy || !current) return;
    setBusy(true);
    setProblem(false);
    const ok = await agreeTerms(current);
    if (ok) await reloadProfile();
    else setProblem(true);
    setBusy(false);
  }

  return (
    <View style={[StyleSheet.absoluteFill, styles.backdrop]} accessibilityViewIsModal>
      <View style={[styles.sheet, { paddingBottom: Math.max(30, insets.bottom + 8) }]}>
        <Text style={styles.title} accessibilityRole="header">
          {firstTime ? 'Before you go on' : 'We updated our terms'}
        </Text>
        <Text style={styles.body}>
          {firstTime ? 'Please read and agree to our ' : 'Have a look at the new '}
          <Text style={styles.link} accessibilityRole="link" onPress={() => router.push('/legal/terms')}>
            Terms of Service
          </Text>
          {' and '}
          <Text style={styles.link} accessibilityRole="link" onPress={() => router.push('/legal/privacy')}>
            Privacy Policy
          </Text>
          {firstTime ? ' to keep using Duoreels.' : '. Agree to keep using Duoreels.'}
        </Text>
        {problem && <Text style={styles.problem}>Couldn&apos;t save that. Check your connection and try again.</Text>}
        <MainButton label="I agree" onPress={agree} loading={busy} style={styles.button} />
        <Pressable accessibilityRole="button" onPress={signOut} hitSlop={8} style={styles.signOut}>
          <Text style={styles.signOutText}>Sign out</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  backdrop: { backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end', zIndex: 100 },
  sheet: {
    backgroundColor: Color.surface,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    paddingTop: 24,
    paddingHorizontal: Space.screenEdge,
  },
  title: { ...Type.heading, lineHeight: 26, color: Color.white },
  body: { fontFamily: Font.regular, fontSize: 16, lineHeight: 24, color: Color.text2, marginTop: 8 },
  link: { fontFamily: Font.semibold, color: Color.violet },
  problem: { ...Type.label, fontFamily: Font.regular, color: Color.white, marginTop: 12 },
  button: { marginTop: Space.groups },
  signOut: { alignSelf: 'center', minHeight: MinTap, justifyContent: 'center', marginTop: 4, paddingHorizontal: 16 },
  signOutText: { ...Type.label, color: Color.meta },
}));
