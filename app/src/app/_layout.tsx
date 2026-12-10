import { BigShouldersDisplay_900Black } from '@expo-google-fonts/big-shoulders-display';
import { Geist_400Regular } from '@expo-google-fonts/geist/400Regular';
import { Geist_500Medium } from '@expo-google-fonts/geist/500Medium';
import { Geist_600SemiBold } from '@expo-google-fonts/geist/600SemiBold';
import { Geist_700Bold } from '@expo-google-fonts/geist/700Bold';
import { GeistMono_500Medium } from '@expo-google-fonts/geist-mono/500Medium';
import { useFonts } from 'expo-font';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider, router, usePathname } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect, useRef } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { ActivityIndicator, Platform, Pressable, StyleSheet, Text, useColorScheme, useWindowDimensions, View } from 'react-native';

import { OfflineBanner } from '@/components/brand/offline-banner';
import { MainButton } from '@/components/brand/ui';
import { AppErrorBoundary, RouteErrorScreen } from '@/components/error-boundary';
import { TermsGate } from '@/components/legal/terms-gate';
import { Color, MinTap, Space, Type, themed } from '@/constants/brand';
import { AuthProvider, useAuth } from '@/providers/auth-provider';
import { completeWebOAuth } from '@/lib/social-auth';
import { useOnline } from '@/lib/net';
import { captureWebOpen } from '@/lib/web-open';
import { startOfflineQueue } from '@/lib/offline-senders';
import { WebFrame } from '@/components/web/web-frame';

// Never a red or blank screen: a crash in the root layout shows "Something went wrong" (Expo Router),
// and so does a crash in any one screen, without taking the rest of the app down.
export const ErrorBoundary = RouteErrorScreen;
export const unstable_settings = { screenErrorBoundary: RouteErrorScreen };

// Notes, messages and uploads made offline go up when the phone is back online (and on start).
startOfflineQueue();

// Web: remember "?open=…" before the sign-in redirect drops it.
captureWebOpen();
// Web: back from Continue with Google with the session in the address.
completeWebOAuth();

SplashScreen.preventAutoHideAsync();

// Web: dark, and see-through so the log-in pop-up's frosted glass shows (screens set their own black).
const WEB_THEME = { ...DarkTheme, colors: { ...DarkTheme.colors, background: 'transparent' } };

export default function RootLayout() {
  const colorScheme = useColorScheme();
  const [fontsLoaded, fontError] = useFonts({
    BigShouldersDisplay_900Black,
    Geist_400Regular,
    Geist_500Medium,
    Geist_600SemiBold,
    Geist_700Bold,
    GeistMono_500Medium,
  });

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <ThemeProvider value={Platform.OS === 'web' ? WEB_THEME : colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
        <AuthProvider>
          <WebFrame>
            <AppErrorBoundary>
              <RootNavigator ready={fontsLoaded || !!fontError} />
            </AppErrorBoundary>
          </WebFrame>
          {/* On every screen, signed in or out. */}
          <OfflineBanner />
        </AuthProvider>
      </ThemeProvider>
    </GestureHandlerRootView>
  );
}

function RootNavigator({ ready }: { ready: boolean }) {
  const { session, profile, profileStatus, isLoading, reloadProfile, signOut } = useAuth();
  const { width } = useWindowDimensions();
  const show = ready && !isLoading;
  // Web, signed out, wide screen: log-in sits in WebFrame's frosted pop-up, so let it show through.
  const glassy = Platform.OS === 'web' && !session && width >= 720;

  useEffect(() => {
    if (show) SplashScreen.hideAsync();
  }, [show]);

  // Where a signed-in person lands. Left to itself, the router could drop someone who just
  // entered their code on the Terms page (it's open to everyone), so we choose for it:
  //  • just signed in, or opened the app signed in: from a signed-out screen or a legal page,
  //    go to "Set up your profile" (new) or home. A link (an invite) is left alone.
  //  • after that, someone not set up yet always goes back to setup, except legal pages they open.
  const pathname = usePathname();
  const userId = session?.user.id ?? null;
  const profileKnown = show && !!session && profileStatus !== 'loading' && profileStatus !== 'error';
  const setUpNow = !!profile?.onboarded_at;
  const landedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!userId) {
      landedFor.current = null;
      return;
    }
    if (!profileKnown) return;
    const home = setUpNow ? '/' : '/setup-profile';
    if (landedFor.current !== userId) {
      const signedOutPage = ['/', '/splash', '/welcome', '/sign-in'].includes(pathname) || pathname.startsWith('/legal');
      // Keep steering until the router is actually there (a replace sent mid-switch can be lost).
      if (signedOutPage && pathname !== home) return router.replace(home);
      landedFor.current = userId;
      return;
    }
    if (setUpNow) return;
    if (pathname === '/setup-profile' || pathname === '/auth-callback' || pathname.startsWith('/legal')) return;
    router.replace('/setup-profile');
  }, [userId, profileKnown, setUpNow, pathname]);

  if (!show) {
    return null;
  }

  // Signed in, but we don't know yet whether they've set up their profile.
  if (session && profileStatus === 'loading') {
    return <LoadingScreen />;
  }
  if (session && profileStatus === 'error') {
    return <ProfileErrorScreen onRetry={reloadProfile} onSignOut={signOut} />;
  }

  const setUp = !!profile?.onboarded_at;

  return (
    <>
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: glassy ? 'transparent' : Color.black } }}>
        <Stack.Protected guard={!!session && setUp}>
          <Stack.Screen name="(app)" />
        </Stack.Protected>
        <Stack.Protected guard={!!session && !setUp}>
          <Stack.Screen name="setup-profile" />
        </Stack.Protected>
        <Stack.Protected guard={!session}>
          <Stack.Screen name="splash" options={{ animation: 'none' }} />
          <Stack.Screen name="welcome" options={{ animation: 'fade' }} />
          <Stack.Screen name="sign-in" />
        </Stack.Protected>
        {/* Continue with Google comes back here (finishes the sign-in, then moves on). */}
        <Stack.Screen name="auth-callback" options={{ animation: 'none' }} />
        {/* Privacy Policy and Terms: open signed in or out (Welcome, Sign in, Me, the terms sheet). */}
        <Stack.Screen name="legal/privacy" />
        <Stack.Screen name="legal/terms" />
      </Stack>
      {/* Signed in: sends the sign-up "I agree", or asks again when the terms change. */}
      {session && <TermsGate />}
    </>
  );
}

function LoadingScreen() {
  return (
    <View style={styles.centre}>
      <ActivityIndicator color={Color.violet} />
    </View>
  );
}

function ProfileErrorScreen({ onRetry, onSignOut }: { onRetry: () => void; onSignOut: () => void }) {
  const online = useOnline();
  const retry = useRef(onRetry);
  useEffect(() => {
    retry.current = onRetry;
  });
  const wasOffline = useRef(!online);
  // Back online: try again by itself.
  useEffect(() => {
    if (!online) wasOffline.current = true;
    else if (wasOffline.current) {
      wasOffline.current = false;
      retry.current();
    }
  }, [online]);
  return (
    <View style={styles.centre}>
      <Text style={styles.message}>{online ? 'Couldn’t load your profile · try again' : 'You’re offline · your profile loads when you’re back'}</Text>
      <View style={styles.actions}>
        <MainButton label="Try again" onPress={onRetry} />
        <Pressable accessibilityRole="button" onPress={onSignOut} hitSlop={12} style={styles.signOut}>
          <Text style={styles.link}>Sign out</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  centre: {
    flex: 1,
    backgroundColor: Color.black,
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
  actions: {
    alignSelf: 'stretch',
    gap: Space.screenEdge,
  },
  signOut: {
    alignSelf: 'center',
    minHeight: MinTap,
    justifyContent: 'center',
  },
  link: {
    ...Type.label,
    color: Color.violet,
  },
}));
