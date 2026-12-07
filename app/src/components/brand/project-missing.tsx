/**
 * A project screen opened before (or without) its project: never a blank screen.
 * Projects still loading → spinner; couldn't load → Try again; loaded but not there → Back.
 */
import { router } from 'expo-router';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BigButton } from '@/components/brand/bits';
import { ErrorState } from '@/components/brand/error-state';
import { PageTop } from '@/components/brand/top-bar';
import { Color, Space, Type } from '@/constants/brand';
import { useProjects } from '@/providers/projects-provider';

export function ProjectMissing() {
  const insets = useSafeAreaInsets();
  const { status, reload } = useProjects();
  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <PageTop title="" />
      {status === 'loading' ? (
        <View style={styles.centre}>
          <ActivityIndicator color={Color.violet} />
        </View>
      ) : status === 'error' ? (
        <ErrorState title="Couldn’t load this project" onRetry={reload} />
      ) : (
        <View style={styles.centre}>
          <Text style={styles.line}>This project isn’t here anymore · it may have been deleted</Text>
          <BigButton label="Back to projects" tone="control" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} style={{ alignSelf: 'stretch', marginTop: Space.screenEdge }} />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Color.black },
  centre: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: Space.screenEdge },
  line: { ...Type.body, color: Color.text2, textAlign: 'center' },
});
