import RNMaskedView from '@react-native-masked-view/masked-view';
import { LinearGradient } from 'expo-linear-gradient';
import { Redirect, router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState, type ComponentType, type ReactElement, type ReactNode } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, Text, useWindowDimensions, View, type ViewProps } from 'react-native';
import Animated, { Easing, Keyframe } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import { LogoMark } from '@/components/brand/logo-mark';
import { AgreeRow, type AgreeRowHandle } from '@/components/legal/agree-row';
import { PhotoWall } from '@/components/brand/photo-wall';
import { peekGoodbye, takeGoodbye } from '@/lib/account-data';
import { appleAvailable, signInWithApple, signInWithGoogle } from '@/lib/social-auth';
import { useAgreedTick } from '@/lib/terms';
import { useAuth } from '@/providers/auth-provider';
import { Color, cssAngle, Font, MinTap, Radius, Type } from '@/constants/brand';

// The library's class-based types don't line up with React 19.3's; the component itself works.
const MaskedView = RNMaskedView as unknown as ComponentType<ViewProps & { maskElement: ReactElement }>;

const CANVAS_HEIGHT = 844;
const HERO_HEIGHT = 620; // .whero on the 390×844 canvas
const ease = Easing.bezier(0.2, 0.8, 0.2, 1);

// .stag > * → s24, staggered 0.04 s
const slideIn = (index: number) =>
  new Keyframe({
    0: { opacity: 0, transform: [{ translateX: -44 }, { translateY: 20 }] },
    100: { opacity: 1, transform: [{ translateX: 0 }, { translateY: 0 }], easing: ease },
  })
    .duration(550)
    .delay(index * 40);

/** On the web, log in straight away with email (the usual web pattern); the app keeps the welcome screen. */
export default function WelcomeScreen() {
  if (Platform.OS === 'web') return <Redirect href="/sign-in" />;
  return <NativeWelcome />;
}

function NativeWelcome() {
  const { height } = useWindowDimensions();
  const heroHeight = Math.round((height * HERO_HEIGHT) / CANVAS_HEIGHT);
  const [notice, setNotice] = useState<string | null>(() => (peekGoodbye() ? 'Your account is deleted' : null));
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
  }, []);

  // Just deleted your account (Me → Delete account): say so once.
  useEffect(() => {
    if (!takeGoodbye()) return;
    noticeTimer.current = setTimeout(() => setNotice(null), 5000);
  }, []);

  const { reloadProfile } = useAuth();
  const [apple, setApple] = useState(false);
  // Google shows only once it's switched on in Supabase (Auth › Providers), so no dead button.
  const [google, setGoogle] = useState(false);
  const [busy, setBusy] = useState<'apple' | 'google' | null>(null);
  // Every way in stays off until "I agree to the Terms… and Privacy Policy" is ticked.
  const [agreed] = useAgreedTick();
  const agreeRow = useRef<AgreeRowHandle>(null);
  useEffect(() => {
    appleAvailable().then(setApple);
    fetch(`${process.env.EXPO_PUBLIC_SUPABASE_URL}/auth/v1/settings`, { headers: { apikey: process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? '' } })
      .then((r) => r.json())
      .then((j) => setGoogle(j?.external?.google === true))
      .catch(() => {});
  }, []);

  function say(message: string) {
    setNotice(message);
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    noticeTimer.current = setTimeout(() => setNotice(null), 4000);
  }

  // Signed in → the root layout opens "Set up your profile" (new) or Home by itself.
  async function continueWith(provider: 'apple' | 'google') {
    if (!agreed) return agreeRow.current?.nudge();
    if (busy) return;
    setBusy(provider);
    const error = provider === 'apple' ? await signInWithApple() : await signInWithGoogle();
    setBusy(null);
    if (error) say(error);
    else if (provider === 'apple') reloadProfile(); // picks up the name Apple gave
  }

  return (
    <View style={styles.container}>
      <StatusBar style="light" />

      {/* Violet glow rising from the bottom */}
      <LinearGradient
        pointerEvents="none"
        colors={['rgba(16,11,25,0)', 'rgba(105,41,212,0.55)', Color.violetDeep]}
        locations={[0, 0.7, 1]}
        style={styles.glowFloor}
      />

      {/* Slanted photo wall that fades diagonally into the background */}
      <MaskedView
        pointerEvents="none"
        style={[styles.hero, { height: heroHeight }]}
        maskElement={
          <LinearGradient
            colors={['#000', '#000', 'rgba(0,0,0,0.55)', 'rgba(0,0,0,0.18)', 'transparent']}
            locations={[0, 0.3, 0.52, 0.68, 0.84]}
            {...cssAngle(168)}
            style={StyleSheet.absoluteFill}
          />
        }>
        <PhotoWall variant="welcome" style={styles.wall} />
        <LinearGradient
          colors={['rgba(16,11,25,0.5)', 'rgba(16,11,25,0.3)', 'rgba(16,11,25,0.6)', 'rgba(16,11,25,0.85)']}
          locations={[0, 0.22, 0.45, 0.7]}
          style={StyleSheet.absoluteFill}
        />
        <LinearGradient
          colors={['rgba(16,11,25,0.5)', 'rgba(16,11,25,0)']}
          locations={[0, 0.7]}
          start={{ x: 0, y: 0.5 }}
          end={{ x: 1, y: 0.5 }}
          style={StyleSheet.absoluteFill}
        />
      </MaskedView>

      <SafeAreaView style={styles.content}>
        <View style={styles.intro}>
          <Animated.View entering={slideIn(0)}>
            <LogoMark size={54} />
          </Animated.View>
          <Animated.Text entering={slideIn(1)} style={styles.headline} accessibilityRole="header">
            {'IT TAKES\nTWO.'}
          </Animated.Text>
          <Animated.Text entering={slideIn(2)} style={styles.introLine}>
            Creator and editor on the same frame. Leave the note right on the video, and nobody has to ask “which part?”
          </Animated.Text>
        </View>

        <View style={styles.actions}>
          {apple && (
            <Animated.View entering={slideIn(0)}>
              <AuthButton icon={<AppleIcon />} label="Continue with Apple" busy={busy === 'apple'} off={!agreed} onPress={() => continueWith('apple')} />
            </Animated.View>
          )}
          {google && (
            <Animated.View entering={slideIn(1)}>
              <AuthButton icon={<GoogleIcon />} label="Continue with Google" busy={busy === 'google'} off={!agreed} onPress={() => continueWith('google')} />
            </Animated.View>
          )}
          <Animated.View entering={slideIn(2)}>
            <AuthButton icon={<MailIcon />} label="Continue with email" off={!agreed} onPress={() => (agreed ? router.push('/sign-in') : agreeRow.current?.nudge())} />
          </Animated.View>
          <Animated.View entering={slideIn(3)}>
            <AgreeRow ref={agreeRow} center />
          </Animated.View>
          {notice && (
            <Text style={styles.terms} accessibilityLiveRegion="polite">
              {notice}
            </Text>
          )}
        </View>
      </SafeAreaView>
    </View>
  );
}

/** Grey button with the icon fixed on the left and the text centred (.btn-sec.btn-auth). */
/** `off`: shown dimmed and doesn't sign in (onPress still runs, to nudge the "I agree" tick). */
function AuthButton({ icon, label, onPress, busy, off }: { icon: ReactNode; label: string; onPress: () => void; busy?: boolean; off?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ busy: !!busy, disabled: !!off }}
      onPress={onPress}
      style={({ pressed }) => [styles.authButton, off && styles.authButtonOff, pressed && !off && styles.authButtonPressed]}>
      <View style={styles.authIcon}>{icon}</View>
      {busy ? <ActivityIndicator color={Color.white} /> : <Text style={styles.authLabel}>{label}</Text>}
    </Pressable>
  );
}

function AppleIcon() {
  return (
    <Svg width={19} height={19} viewBox="0 0 24 24">
      <Path
        fill={Color.white}
        d="M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701"
      />
    </Svg>
  );
}

function GoogleIcon() {
  return (
    <Svg width={17} height={17} viewBox="0 0 24 24">
      <Path
        fill={Color.white}
        d="M12.48 10.92v3.28h7.84c-.24 1.84-.853 3.187-1.787 4.133-1.147 1.147-2.933 2.4-6.053 2.4-4.827 0-8.6-3.893-8.6-8.72s3.773-8.72 8.6-8.72c2.6 0 4.507 1.027 5.907 2.347l2.307-2.307C18.747 1.44 16.133 0 12.48 0 5.867 0 .307 5.387.307 12s5.56 12 12.173 12c3.573 0 6.267-1.173 8.373-3.36 2.16-2.16 2.84-5.213 2.84-7.667 0-.76-.053-1.467-.173-2.053H12.48z"
      />
    </Svg>
  );
}

function MailIcon() {
  return (
    <Svg width={20} height={20} viewBox="0 0 24 24">
      <Path
        fill={Color.white}
        d="M20 4H4c-1.1 0-1.99.9-1.99 2L2 18c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2zm0 4-8 5-8-5V6l8 5 8-5v2z"
      />
    </Svg>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Color.ink,
  },
  glowFloor: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: '60%',
    opacity: 0.75,
  },
  hero: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    overflow: 'hidden',
  },
  wall: {
    left: 5,
    right: 5,
    top: -150,
    height: 900,
  },
  content: {
    flex: 1,
    paddingHorizontal: 24,
    paddingBottom: 16,
  },
  intro: {
    marginTop: 96,
  },
  headline: {
    marginTop: 22,
    fontFamily: Font.display,
    fontSize: 64,
    lineHeight: 68,
    paddingTop: 4,
    letterSpacing: 0.32,
    color: Color.white,
  },
  introLine: {
    ...Type.body,
    marginTop: 14,
    maxWidth: 300,
    color: Color.text2,
  },
  actions: {
    marginTop: 'auto',
    gap: 10,
  },
  authButton: {
    height: 48,
    minHeight: MinTap,
    borderRadius: Radius.input,
    backgroundColor: Color.control,
    alignItems: 'center',
    justifyContent: 'center',
  },
  authButtonOff: {
    opacity: 0.45,
  },
  authButtonPressed: {
    backgroundColor: Color.controlPressed,
    transform: [{ scale: 0.97 }],
  },
  authIcon: {
    position: 'absolute',
    left: 22,
    width: 22,
    height: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  authLabel: {
    fontFamily: Font.semibold,
    fontSize: 15,
    color: Color.white,
  },
  terms: {
    ...Type.label,
    fontFamily: Font.regular,
    marginTop: 6,
    textAlign: 'center',
    color: Color.meta,
  },
});
