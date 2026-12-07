/**
 * Where Continue with Google comes back to (…/auth-callback). Usually the in-app browser hands
 * the answer straight to the welcome screen and nobody sees this; when the phone opens the link
 * instead (some Android browsers), this finishes the sign-in and moves on.
 */
import { router, useLocalSearchParams } from 'expo-router';
import * as Linking from 'expo-linking';
import { useEffect } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { Color } from '@/constants/brand';
import { completeAuthFromUrl } from '@/lib/social-auth';
import { useAuth } from '@/providers/auth-provider';

export default function AuthCallbackScreen() {
  const url = Linking.useLinkingURL();
  const params = useLocalSearchParams();
  const { session, profileStatus, profile } = useAuth();

  useEffect(() => {
    if (url) completeAuthFromUrl(url);
    else if (typeof params.code === 'string') completeAuthFromUrl(`x://auth-callback?code=${encodeURIComponent(params.code)}`);
  }, [url, params.code]);

  // Signed in (or it didn't work): leave for the right screen.
  useEffect(() => {
    if (session && profileStatus === 'ready') {
      router.replace(profile?.onboarded_at ? '/' : '/setup-profile');
      return;
    }
    if (session) return;
    const t = setTimeout(() => router.replace('/welcome'), 4000);
    return () => clearTimeout(t);
  }, [session, profileStatus, profile?.onboarded_at]);

  return (
    <View style={styles.centre}>
      <ActivityIndicator color={Color.violet} />
    </View>
  );
}

const styles = StyleSheet.create({
  centre: { flex: 1, backgroundColor: Color.black, alignItems: 'center', justifyContent: 'center' },
});
