/** /legal/privacy and /legal/terms: work signed in and signed out (root layout, outside the guards). */
import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { TopBar } from '@/components/brand/ui';
import { LegalDoc } from '@/components/legal/legal-doc';
import { Color, Space } from '@/constants/brand';
import type { LegalBlock } from '@/legal/types';
import { useAuth } from '@/providers/auth-provider';

export function LegalScreen({ blocks }: { blocks: LegalBlock[] }) {
  const { session, profile } = useAuth();
  // Nothing to go back to (opened first): go where this person belongs, never a screen they can't see.
  const back = () => {
    if (router.canGoBack()) return router.back();
    router.replace(!session ? '/welcome' : profile?.onboarded_at ? '/' : '/setup-profile');
  };
  return (
    <View style={styles.screen}>
      <StatusBar style="light" />
      <SafeAreaView style={styles.flex} edges={['top']}>
        <TopBar onBack={back} />
        <ScrollView style={styles.flex} contentContainerStyle={styles.pad}>
          <SafeAreaView edges={['bottom']}>
            <LegalDoc blocks={blocks} />
          </SafeAreaView>
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Color.black },
  flex: { flex: 1 },
  pad: { paddingHorizontal: Space.screenEdge, paddingTop: 4, paddingBottom: 40 },
});
