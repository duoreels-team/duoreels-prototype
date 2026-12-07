/**
 * Editor view · AI to-do list (Editor VIP perk "AI to-do list from every note").
 * Sits above the creator's notes in the editor's notes sheet: one action per item, in time
 * order. Tick an item → ticks the note(s) it came from. Tap it → the video jumps there.
 * Made by Groq through the "write" function, saved per version (note_todos), and made
 * again only when new notes arrive. Free editors see it locked, like "Who viewed you".
 */
import { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withRepeat, withSequence, withTiming } from 'react-native-reanimated';

import { Icon } from '@/components/brand/icons';
import { VipPill } from '@/components/brand/bits';
import { List, Row } from '@/components/editor/ed-bits';
import { EdPlansSheet } from '@/components/editor/ed-plans';
import { Color, Font, themed } from '@/constants/brand';
import { AI_FAIL, aiCall, covers, savedTodo, sigOf, type TodoItem } from '@/lib/ai';
import { useEd } from '@/lib/ed-state';
import { fmt, fmtRange, type Note } from '@/lib/review';
import { useAuth } from '@/providers/auth-provider';
import { useOverlay } from '@/providers/overlay-provider';

type Props = {
  projectId: string;
  versionId: string;
  /** The notes the list is made from: this version's, plus older ones still open. */
  notes: Note[];
  /** Every note the editor can see (so a ticked older note still shows as done). */
  all: Note[];
  /** Tick or untick these notes (same as ticking them in the list below). */
  onTick: (ids: string[], done: boolean) => void;
  /** Tap an item: jump to its first note. */
  onSeek?: (noteId: string) => void;
};

export function EdTodo(props: Props) {
  const ed = useEd();
  const { openSheet } = useOverlay();
  if (ed.plan === 'free') {
    return (
      <List inSheet style={{ marginTop: 8, marginBottom: 4 }}>
        <Row first icon="spark" title="AI to-do list" sub="With Editor VIP" right={<VipPill tier="vip" />} chevron={false} onPress={() => openSheet(<EdPlansSheet pick="vip" />)} />
      </List>
    );
  }
  if (!props.notes.length) return null;
  return <TodoList {...props} />;
}

function TodoList({ projectId, versionId, notes, all, onTick, onSeek }: Props) {
  const { toast } = useOverlay();
  const { reloadProfile } = useAuth();
  const [items, setItems] = useState<TodoItem[] | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [tries, setTries] = useState(0);
  // Re-check only when notes are added or their words change (ticking doesn't remake it).
  const sig = sigOf(notes);

  useEffect(() => {
    let live = true;
    (async () => {
      setState('loading');
      try {
        const saved = await savedTodo(versionId);
        if (!live) return;
        if (saved && Array.isArray(saved.items) && covers(saved.notes_sig, notes)) {
          setItems(saved.items);
          setState('ready');
          return;
        }
        const r = await aiCall<{ items: TodoItem[]; cached: boolean }>('todo', { projectId, versionId });
        if (!live) return;
        if (!r.data || !Array.isArray(r.data.items)) {
          setState('error');
          toast(AI_FAIL[r.fail ?? 'bad'], undefined, false);
          return;
        }
        setItems(r.data.items);
        setState('ready');
        if (!r.data.cached) reloadProfile();
      } catch (e) {
        console.warn('[ai] todo failed', e);
        if (live) setState('error');
      }
    })();
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- sig stands for the notes
  }, [projectId, versionId, sig, tries]);

  const byId = useMemo(() => new Map(all.map((n) => [n.id, n])), [all]);
  // Notes ticked since the list was made still count; notes gone from the list are skipped.
  const shown = (items ?? []).map((it) => {
    const ns = it.note_ids.map((i) => byId.get(i)).filter((n): n is Note => !!n);
    return { it, ids: ns.map((n) => n.id), done: ns.length > 0 && ns.every((n) => n.done) };
  }).filter((x) => x.ids.length);
  const left = shown.filter((x) => !x.done).length;

  return (
    <View style={styles.box}>
      <View style={styles.head}>
        <Icon name="spark" size={18} color={Color.violet} />
        <Text style={styles.label}>AI TO-DO</Text>
        <Text style={styles.meta}>{state === 'ready' ? (left ? `${left} of ${shown.length} left` : 'All done') : ''}</Text>
      </View>

      {state === 'loading' && <Pulse />}
      {state === 'error' && (
        <Pressable accessibilityRole="button" onPress={() => setTries((n) => n + 1)} style={styles.retry} hitSlop={6}>
          <Text style={styles.retryText}>Couldn’t make the list · Try again</Text>
        </Pressable>
      )}
      {state === 'ready' && !shown.length && <Text style={styles.metaLine}>Nothing to do yet · the creator’s notes turn into tasks here</Text>}
      {state === 'ready' &&
        shown.map(({ it, ids, done }) => (
          <View key={ids.join()} style={[styles.row, done && { opacity: 0.35 }]}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={done ? 'Not done yet' : 'Mark done'}
              accessibilityState={{ checked: done }}
              onPress={() => onTick(ids, !done)}
              hitSlop={8}
              style={[styles.circ, done && styles.circOn]}>
              {done && <Icon name="check" size={14} strokeWidth={2.4} />}
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel={`Go to ${fmt(it.time)}`} disabled={!onSeek} onPress={() => onSeek?.(ids[0])} style={styles.flex}>
              <Text style={styles.time}>{it.end != null ? fmtRange({ time_seconds: it.time, end_seconds: it.end }) : fmt(it.time)}</Text>
              <Text style={styles.task}>{it.task}</Text>
            </Pressable>
          </View>
        ))}
    </View>
  );
}

/** While the list is being made: three soft lines. */
function Pulse() {
  const o = useSharedValue(1);
  useEffect(() => {
    o.value = withRepeat(withSequence(withTiming(0.35, { duration: 550 }), withTiming(1, { duration: 550 })), -1);
  }, [o]);
  const a = useAnimatedStyle(() => ({ opacity: o.value }));
  return (
    <Animated.View style={[{ gap: 10, paddingVertical: 8 }, a]} accessibilityLabel="Making your to-do list">
      <Text style={styles.metaLine}>Making your to-do list…</Text>
      {[0.9, 0.7, 0.8].map((w) => (
        <View key={w} style={[styles.bar, { width: `${w * 100}%` }]} />
      ))}
    </Animated.View>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    box: { backgroundColor: Color.control, borderRadius: 16, paddingHorizontal: 16, paddingTop: 14, paddingBottom: 6, marginTop: 8, marginBottom: 4 },
    head: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 4 },
    label: { flex: 1, fontFamily: Font.mono, fontSize: 13, lineHeight: 18, letterSpacing: 0.6, color: Color.violet },
    meta: { fontFamily: Font.semibold, fontSize: 14, lineHeight: 20, color: Color.meta },
    metaLine: { fontFamily: Font.semibold, fontSize: 14, lineHeight: 20, color: Color.meta, paddingBottom: 8 },
    row: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingVertical: 10 },
    flex: { flex: 1, minWidth: 0 },
    time: { fontFamily: Font.mono, fontSize: 13, lineHeight: 18, color: Color.violet },
    task: { fontFamily: Font.regular, fontSize: 15, lineHeight: 21, color: Color.white, marginTop: 2 },
    circ: { width: 24, height: 24, borderRadius: 12, borderWidth: 1.5, borderColor: Color.meta, alignItems: 'center', justifyContent: 'center', marginTop: 4 },
    circOn: { backgroundColor: '#3A3A40', borderColor: '#3A3A40' },
    bar: { height: 12, borderRadius: 6, backgroundColor: Color.controlPressed },
    retry: { paddingVertical: 10 },
    retryText: { fontFamily: Font.semibold, fontSize: 14, lineHeight: 20, color: Color.violet },
  }),
);
