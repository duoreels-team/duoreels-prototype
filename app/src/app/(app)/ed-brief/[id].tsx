/**
 * Editor view · Brief and terms (prototype V['ed-brief'], 2edde01): the creator's brief,
 * references (tap for full size), the terms, then More time · Extra round.
 */
import { Image } from 'expo-image';
import { useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/brand/icons';
import { PageTop } from '@/components/brand/top-bar';
import { edStyles, List, SecButton } from '@/components/editor/ed-bits';
import { ExtraRoundSheet, MoreTimeSheet, RefSheet, useCreatorName, useEdP } from '@/components/editor/ed-sheets';
import { Color, Font, Space } from '@/constants/brand';
import { usePaymentsEnabled } from '@/lib/payments';
import { usd } from '@/lib/review';
import { SAMPLE_IMAGES } from '@/lib/sample-images';
import { useOverlay } from '@/providers/overlay-provider';

type SampleKey = keyof typeof SAMPLE_IMAGES;

/** The prototype's briefs and references for the sample projects, by cover photo. */
const BRIEFS: Record<string, string> = {
  mr: 'A calm 5 am routine. Coffee first, phone later. Under 45 s, warm colour, words on screen.',
  cafe: 'Opening day at a friend’s café. Busy and happy, 30–45 s. Logo at the end.',
  wed: 'Teaser for a garden wedding. Vows audio over slow shots, 60–90 s. No close-ups of guests.',
  mk4: 'Reels, 30–45 s. Fast cuts, warm grade, captions on. Start on the sizzle.',
};
const REFS: Record<string, SampleKey[]> = {
  mr: ['mk1', 'mk3', 'c3'],
  cafe: ['c2', 'mk5', 'cafe'],
  wed: ['s14', 's16', 'wed'],
  mk4: ['mk4', 'mk1', 'mk2'],
};

export default function EdBrief() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const paymentsOn = usePaymentsEnabled();
  const p = useEdP(id);
  const me = useCreatorName(id);
  const { openSheet } = useOverlay();

  if (!p) {
    return (
      <View style={[styles.screen, { paddingTop: insets.top }]}>
        <PageTop title="Brief and terms" />
      </View>
    );
  }

  const key = p.project.cover_image?.startsWith('sample:') ? p.project.cover_image.slice(7) : '';
  // Sample briefs and reference pictures belong to the sample projects only.
  const sample = !!p.project.is_sample;
  const brief = p.project.brief?.trim() || (sample ? BRIEFS[key] : '') || '';
  const refs = sample ? (REFS[key] ?? REFS.mr) : [];
  const up = p.project.upfront_percent || 50;
  const payOn = paymentsOn;
  const terms: [string, string][] = [
    ['Price', usd(p.price)],
    ['Rounds', `${p.round} of ${p.rounds} · ${Math.max(0, p.rounds - p.round)} left`],
    [`v${p.v + 1} due`, p.due || '—'],
    ['Payment', payOn ? 'All of it when the final is approved' : `${up}% paid · ${100 - up}% on approval`],
  ];

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <StatusBar style="light" />
      <PageTop title="Brief and terms" sub={`${p.t} · from ${me}`} />
      <ScrollView contentContainerStyle={[styles.pad, { paddingBottom: 40 + insets.bottom }]}>
        <Text style={[styles.lbl, { marginTop: 14 }]}>THE BRIEF</Text>
        <View style={styles.card}>
          <Text style={[edStyles.t15, brief ? null : { color: Color.meta }]}>{brief || 'No brief yet.'}</Text>
        </View>

        <Text style={styles.lbl}>REFERENCES</Text>
        <View style={styles.grid}>
          {refs.length === 0 && <Text style={edStyles.meta}>No references yet.</Text>}
          {refs.map((r, i) => (
            <Pressable key={`${r}${i}`} accessibilityRole="button" accessibilityLabel={`Reference ${i + 1}`} onPress={() => openSheet(<RefSheet source={SAMPLE_IMAGES[r]} projectId={id} />)} style={({ pressed }) => [styles.reel, pressed && { opacity: 0.85 }]}>
              <Image source={SAMPLE_IMAGES[r]} style={StyleSheet.absoluteFill} contentFit="cover" />
              <View style={styles.dur}>
                <Icon name="play" size={12} />
              </View>
            </Pressable>
          ))}
        </View>

        <Text style={styles.lbl}>TERMS</Text>
        <List>
          {terms.map(([a, b], i) => (
            <View key={a} style={[styles.row, i > 0 && styles.rowLine]}>
              <Text style={[edStyles.meta, styles.flex, { fontSize: 15 }]}>{a}</Text>
              <Text style={edStyles.lab}>{b}</Text>
            </View>
          ))}
        </List>

        <View style={styles.pair}>
          <SecButton label="More time" icon="clock" onPress={() => openSheet(<MoreTimeSheet id={id} />)} style={styles.flex} />
          <SecButton label="Extra round" icon="money" onPress={() => openSheet(<ExtraRoundSheet id={id} />)} style={styles.flex} />
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Color.black },
  pad: { paddingHorizontal: Space.screenEdge },
  flex: { flex: 1, minWidth: 0 },
  lbl: { fontFamily: Font.semibold, fontSize: 14, lineHeight: 18, letterSpacing: 1.4, color: Color.meta, marginTop: 20, marginBottom: 8 },
  card: { backgroundColor: Color.surface, borderRadius: 12, padding: 14 },
  grid: { flexDirection: 'row', gap: 8 },
  reel: { flex: 1, aspectRatio: 9 / 13, borderRadius: 8, overflow: 'hidden', backgroundColor: Color.surface },
  dur: { position: 'absolute', left: 4, bottom: 4, height: 20, paddingHorizontal: 5, borderRadius: 5, justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.6)' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, minHeight: 52 },
  rowLine: { borderTopWidth: 1, borderTopColor: '#2A2A2E' },
  pair: { flexDirection: 'row', gap: 10, marginTop: 16 },
});
