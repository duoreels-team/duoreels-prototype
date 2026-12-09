/**
 * Projects tab with no projects yet: one empty slot and one line saying what to do next.
 * Kept short on purpose; the first-run walkthrough is a separate guide.
 */
import { StyleSheet, Text, View } from 'react-native';

import { Icon } from '@/components/brand/icons';
import { Color, Font } from '@/constants/brand';

export function EmptyProjects({ next }: { next: string }) {
  return (
    <View style={styles.wrap} accessibilityRole="summary">
      <View style={styles.slot}>
        <Icon name="video" size={28} color={Color.meta} />
      </View>
      <Text style={styles.title}>No projects yet</Text>
      <Text style={styles.sub}>{next}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', paddingTop: 64, paddingBottom: 24, paddingHorizontal: 32 },
  slot: {
    width: 96,
    height: 128,
    borderRadius: 14,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: '#3A3A42',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 20,
  },
  title: { fontFamily: Font.semibold, fontSize: 18, color: Color.white },
  sub: { fontFamily: Font.regular, fontSize: 15, lineHeight: 21, color: Color.meta, textAlign: 'center', marginTop: 6 },
});
