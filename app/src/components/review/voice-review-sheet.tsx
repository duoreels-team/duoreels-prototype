/**
 * After Voice › Done: what we heard, split where you paused, each with its second.
 * Fix the words or drop a part, then Add as notes. Nothing is pinned until you do.
 */
import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { BigButton } from '@/components/brand/bits';
import { Icon } from '@/components/brand/icons';
import { Color, Font } from '@/constants/brand';
import { fmt } from '@/lib/review';

export type VoicePart = { at: number; text: string };

export function VoiceReviewSheet({ parts, onAdd, onDiscard }: { parts: VoicePart[]; onAdd: (parts: VoicePart[]) => void; onDiscard: () => void }) {
  const [list, setList] = useState(parts);
  const keep = list.filter((p) => p.text.trim());
  return (
    <View>
      <Text style={styles.t20}>Check your voice notes</Text>
      <Text style={styles.meta}>Fix any words, or remove a part. Each one is pinned at its second.</Text>
      <View style={{ marginTop: 14, gap: 10 }}>
        {list.map((p, i) => (
          <View key={i} style={styles.row}>
            <Text style={styles.time}>{fmt(p.at)}</Text>
            <TextInput
              value={p.text}
              onChangeText={(t) => setList((l) => l.map((x, j) => (j === i ? { ...x, text: t } : x)))}
              multiline
              accessibilityLabel={`Note at ${fmt(p.at)}`}
              selectionColor={Color.violet}
              keyboardAppearance="dark"
              style={styles.input}
            />
            <Pressable accessibilityRole="button" accessibilityLabel="Remove" hitSlop={8} onPress={() => setList((l) => l.filter((_, j) => j !== i))} style={styles.x}>
              <Icon name="close" size={16} color={Color.meta} />
            </Pressable>
          </View>
        ))}
      </View>
      {list.length > 1 && (
        <Pressable
          accessibilityRole="button"
          onPress={() => setList((l) => [{ at: l[0].at, text: l.map((x) => x.text.trim()).filter(Boolean).join(' ') }])}
          style={({ pressed }) => [styles.merge, pressed && { opacity: 0.7 }]}>
          <Text style={styles.mergeText}>Make it one note at {fmt(list[0].at)}</Text>
        </Pressable>
      )}
      <BigButton label={keep.length ? `Add ${keep.length} note${keep.length === 1 ? '' : 's'}` : 'Nothing to add'} disabled={!keep.length} onPress={() => onAdd(keep)} style={{ marginTop: 16 }} />
      <Pressable accessibilityRole="button" onPress={onDiscard} hitSlop={8} style={{ alignSelf: 'center', padding: 10 }}>
        <Text style={styles.meta}>Discard recording</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  t20: { fontFamily: Font.bold, fontSize: 20, lineHeight: 24, color: Color.white, marginTop: 4, marginBottom: 4 },
  meta: { fontFamily: Font.regular, fontSize: 14, lineHeight: 20, color: Color.meta },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, padding: 12, borderRadius: 12, backgroundColor: Color.control },
  time: { width: 40, paddingTop: 2, fontFamily: Font.mono, fontSize: 13, lineHeight: 20, color: Color.violet },
  input: { flex: 1, minWidth: 0, padding: 0, fontFamily: Font.regular, fontSize: 15, lineHeight: 21, color: Color.white },
  x: { paddingTop: 2 },
  merge: { alignSelf: 'flex-start', marginTop: 12, paddingVertical: 8, paddingHorizontal: 12, borderRadius: 10, backgroundColor: Color.control },
  mergeText: { fontFamily: Font.semibold, fontSize: 14, lineHeight: 18, color: Color.white },
});
