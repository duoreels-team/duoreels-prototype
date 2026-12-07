/**
 * Where Stripe sends people back to (via the connect-return Edge Function): Checkout, plans,
 * credits, Manage plan and Connect onboarding. Usually the in-app browser hands the answer
 * straight back and nobody sees this; when the phone opens the link instead, this steps back to
 * where they were. On the web the routes also close the payment popup (maybeCompleteAuthSession).
 */
import { router } from 'expo-router';
import { useEffect } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { Color } from '@/constants/brand';

export function ReturnScreen() {
  useEffect(() => {
    const t = setTimeout(() => (router.canGoBack() ? router.back() : router.replace('/')), 300);
    return () => clearTimeout(t);
  }, []);
  return (
    <View style={styles.centre}>
      <ActivityIndicator color={Color.violet} />
    </View>
  );
}

const styles = StyleSheet.create({
  centre: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: Color.black },
});
