/**
 * Review screen bars (prototype drawBottom): the decision bar (#decide), the
 * voice bar, and the tool bar (Voice · Text · Draw · Range · Cover · Notes)
 * or the draw tools (Pen · Arrow · Circle · Undo).
 */
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, type ReactNode } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { Easing, FadeInDown, useAnimatedStyle, useSharedValue, withRepeat, withSequence, withTiming } from 'react-native-reanimated';
import Svg, { Ellipse, Path, Rect } from 'react-native-svg';

import { Avatar } from '@/components/brand/bits';
import { Icon, type IconName } from '@/components/brand/icons';
import { Color, Font, themed } from '@/constants/brand';
import { LiveWave } from '@/lib/voice';

// Web: Reanimated's entering animation leaves the bar position:absolute, so it covered the timeline.
const WEB = Platform.OS === 'web';

const ease = Easing.bezier(0.2, 0.8, 0.2, 1);
export const barIn = FadeInDown.duration(250).easing(ease).withInitialValues({ opacity: 0, transform: [{ translateY: 20 }] });

/* ---------- decision bar (dbar) ---------- */

export function DecisionBar({
  who,
  icon,
  title,
  sub,
  children,
  onHide,
  onText,
}: {
  who?: string;
  icon?: IconName;
  title: ReactNode;
  sub: ReactNode;
  children?: ReactNode;
  onHide?: () => void;
  /** Tap the words (prototype dInfo): opens the same sheet as the button. */
  onText?: () => void;
}) {
  return (
    <Animated.View entering={WEB ? undefined : barIn} style={styles.dbar}>
      {who ? (
        <Avatar k={who} size={32} />
      ) : icon ? (
        <View style={styles.dav}>
          <Icon name={icon} size={20} />
        </View>
      ) : null}
      {/* 2c64f23: full text, wrapping (no cut-off). */}
      {onText ? (
        <Pressable accessibilityRole="button" onPress={onText} style={styles.flex}>
          <Text style={styles.dTitle}>{title}</Text>
          {typeof sub === 'string' ? <Text style={styles.dMeta}>{sub}</Text> : sub}
        </Pressable>
      ) : (
        <View style={styles.flex}>
          <Text style={styles.dTitle}>{title}</Text>
          {typeof sub === 'string' ? <Text style={styles.dMeta}>{sub}</Text> : sub}
        </View>
      )}
      {children}
      {onHide && (
        <Pressable accessibilityRole="button" accessibilityLabel="Hide" onPress={onHide} hitSlop={10} style={styles.dx}>
          <Icon name="close" size={20} color="#8A8A90" />
        </Pressable>
      )}
    </Animated.View>
  );
}

export function DButton({ label, onPress, tone = 'violet', icon }: { label: string; onPress: () => void; tone?: 'violet' | 'control'; icon?: IconName }) {
  const violet = tone === 'violet';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.dbtn, { backgroundColor: violet ? Color.violet : Color.control }, pressed && { transform: [{ scale: 0.97 }] }]}>
      {icon && <Icon name={icon} size={16} color={violet ? Color.black : Color.white} />}
      <Text style={[styles.dbtnText, { color: violet ? Color.black : Color.white }]}>{label.toUpperCase()}</Text>
    </Pressable>
  );
}

/* ---------- voice bar (.voicebar.f) ---------- */


export function VoiceBar({ editorName, seconds, levels, onDone }: { editorName: string; seconds: number; levels: number[]; onDone: () => void }) {
  const pulse = useSharedValue(0);
  useEffect(() => {
    pulse.value = withRepeat(withSequence(withTiming(1, { duration: 700 }), withTiming(0, { duration: 700 })), -1);
  }, [pulse]);
  const ring = useAnimatedStyle(() => ({ shadowRadius: 1 + pulse.value * 8, shadowOpacity: 0.18 + pulse.value * 0.2 }));
  const m = Math.floor(seconds / 60);
  return (
    <Animated.View entering={WEB ? undefined : barIn} style={styles.voicebar}>
      <LinearGradient colors={['rgba(142,108,255,0.35)', 'rgba(61,139,255,0.35)']} start={{ x: 0, y: 0.4 }} end={{ x: 1, y: 0.6 }} style={StyleSheet.absoluteFill} />
      <Animated.View style={[styles.vmic, ring]}>
        <Icon name="mic" size={20} color={Color.black} />
      </Animated.View>
      <View style={{ gap: 2 }}>
        <Text style={styles.dTitle}>Talking to {editorName}</Text>
        <Text style={styles.mono}>
          Listening · {m}:{String(seconds % 60).padStart(2, '0')}
        </Text>
      </View>
      {/* Real levels from the mic. */}
      <View style={styles.wave}>
        <LiveWave levels={levels} bars={14} height={20} />
      </View>
      <Pressable accessibilityRole="button" onPress={onDone} style={({ pressed }) => [styles.card, pressed && { transform: [{ scale: 0.97 }] }]}>
        <Text style={styles.cardText}>DONE</Text>
      </Pressable>
    </Animated.View>
  );
}

/* ---------- tool bar ---------- */

export type ToolKey = 'voice' | 'text' | 'draw' | 'range' | 'cover';
const TOOLS: [IconName, string, ToolKey][] = [
  ['mic', 'Voice', 'voice'],
  ['chat', 'Text', 'text'],
  ['pen', 'Draw', 'draw'],
  ['range', 'Range', 'range'],
  ['cover', 'Cover', 'cover'],
];

export function ToolBar({ enabled, voiceOn, notes, onTool, onNotes }: { enabled: (k: ToolKey) => boolean; voiceOn: boolean; notes: number; onTool: (k: ToolKey) => void; onNotes: () => void }) {
  return (
    <View style={styles.tools}>
      {TOOLS.map(([icon, label, key]) => {
        const on = voiceOn && key === 'voice';
        const ok = enabled(key);
        return (
          <Pressable
            key={key}
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityState={{ disabled: !ok }}
            disabled={!ok}
            onPress={() => onTool(key)}
            style={({ pressed }) => [styles.tl, (pressed || on) && styles.tlOn, !ok && { opacity: 0.3 }]}>
            <Icon name={icon} size={24} strokeWidth={1.6} color={on ? Color.violet : '#DDDDDD'} />
            <Text style={[styles.tlText, on && { color: Color.violet }]} numberOfLines={1}>
              {label}
            </Text>
          </Pressable>
        );
      })}
      <Pressable accessibilityRole="button" accessibilityLabel={`Notes, ${notes}`} onPress={onNotes} style={({ pressed }) => [styles.notesbtn, pressed && { backgroundColor: Color.controlPressed }]}>
        <Text style={styles.notesText}>NOTES</Text>
        {/* 8ee451a: the badge always shows; 0 is a quiet grey badge. */}
        <View style={[styles.badge, notes === 0 && styles.badgeZero]}>
          <Text style={[styles.badgeText, notes === 0 && { color: Color.text2 }]}>{notes}</Text>
        </View>
      </Pressable>
    </View>
  );
}

type DrawKey = 'pen' | 'line' | 'arrow' | 'circle' | 'box';

export function DrawToolBar({ tool, onTool, onUndo }: { tool: DrawKey; onTool: (t: DrawKey) => void; onUndo: () => void }) {
  // prototype draw tools (d04cd7d): Pen · Line · Arrow · Circle · Box | Undo
  const items: [DrawKey, string][] = [
    ['pen', 'Pen'],
    ['line', 'Line'],
    ['arrow', 'Arrow'],
    ['circle', 'Circle'],
    ['box', 'Box'],
  ];
  return (
    <View style={styles.tools}>
      {items.map(([k, label]) => {
        const on = tool === k;
        const c = on ? Color.violet : '#DDDDDD';
        return (
          <Pressable key={k} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected: on }} onPress={() => onTool(k)} style={[styles.tl, on && styles.tlOn]}>
            {k === 'pen' ? (
              <Icon name="pen" size={24} strokeWidth={1.6} color={c} />
            ) : (
              <Svg width={24} height={24} viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth={1.6} strokeLinecap="round">
                {k === 'circle' ? <Ellipse cx={12} cy={12} rx={8} ry={6.5} /> : k === 'box' ? <Rect x={4.5} y={6.5} width={15} height={11} rx={1.5} /> : <Path d={k === 'line' ? 'M5 19 19 5' : 'M5 19 19 5M11 5h8v8'} />}
              </Svg>
            )}
            <Text style={[styles.tlText, on && { color: Color.violet }]} numberOfLines={1}>
              {label}
            </Text>
          </Pressable>
        );
      })}
      <View style={styles.tsep} />
      <Pressable accessibilityRole="button" accessibilityLabel="Undo" onPress={onUndo} style={({ pressed }) => [styles.tl, pressed && styles.tlOn]}>
        <Icon name="undo" size={24} strokeWidth={1.6} color="#DDDDDD" />
        <Text style={styles.tlText}>Undo</Text>
      </Pressable>
    </View>
  );
}

/** prototype .dsws: colour swatches in the draw bar (22 pt, ringed white when picked). */
export function DrawSwatches({ colors, value, onChange }: { colors: string[]; value: string; onChange: (c: string) => void }) {
  return (
    <View style={styles.dsws}>
      {colors.map((c) => (
        <Pressable key={c} accessibilityRole="button" accessibilityLabel="Color" accessibilityState={{ selected: value === c }} onPress={() => onChange(c)} hitSlop={6} style={[styles.dswRing, value === c && styles.dswOn]}>
          <View style={[styles.dsw, { backgroundColor: c }]} />
        </Pressable>
      ))}
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  tsep: { width: 1, alignSelf: 'stretch', marginVertical: 10, marginHorizontal: 4, backgroundColor: '#2A2A2E' },
  dsws: { flexDirection: 'row', gap: 10, marginTop: 6 },
  dswRing: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  dswOn: { borderWidth: 2, borderColor: Color.white },
  dsw: { width: 22, height: 22, borderRadius: 11, borderWidth: 1, borderColor: 'rgba(255,255,255,0.25)' },
  flex: {
    flex: 1,
    minWidth: 0,
  },
  dbar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 68,
    paddingVertical: 12,
    paddingHorizontal: 16,
    backgroundColor: '#141414',
    borderTopWidth: 1,
    borderTopColor: '#222222',
  },
  dav: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#2A2A2E',
    alignItems: 'center',
    justifyContent: 'center',
  },
  dTitle: {
    fontFamily: Font.semibold,
    fontSize: 16,
    lineHeight: 20,
    color: Color.white,
  },
  dMeta: {
    fontFamily: Font.regular,
    fontSize: 14,
    lineHeight: 18,
    color: Color.meta,
    marginTop: 3,
  },
  dx: {
    width: 24,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: -2,
    marginRight: -4,
  },
  dbtn: {
    height: 34,
    paddingHorizontal: 12,
    borderRadius: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  dbtnText: {
    fontFamily: Font.display,
    fontSize: 20,
    lineHeight: 25,
    paddingTop: 2,
    letterSpacing: 0.6,
  },
  voicebar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 64,
    paddingVertical: 10,
    paddingHorizontal: 16,
    overflow: 'hidden',
  },
  vmic: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: Color.violet,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: Color.white,
    shadowOffset: { width: 0, height: 0 },
  },
  mono: {
    fontFamily: Font.mono,
    fontSize: 13,
    lineHeight: 18,
    color: Color.text2,
  },
  wave: {
    flex: 1,
    height: 28,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  waveBar: {
    width: 3,
    borderRadius: 2,
    backgroundColor: Color.white,
  },
  // Voice "Done" (prototype: .btn-sec on rgba(0,0,0,.35), so 48 high, radius 12, Big Shoulders 20). Filled, no outline.
  card: {
    height: 48,
    paddingHorizontal: 14,
    borderRadius: 12,
    backgroundColor: 'rgba(0,0,0,0.35)',
    justifyContent: 'center',
  },
  cardText: {
    fontFamily: Font.display,
    fontSize: 20,
    lineHeight: 25,
    paddingTop: 2,
    letterSpacing: 0.5,
    color: Color.white,
  },
  // Fits any phone width: the tools share what's left, Notes keeps its own width.
  tools: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingTop: 8,
    paddingLeft: 10,
    paddingRight: 16,
  },
  tl: {
    flex: 1,
    minWidth: 0,
    alignItems: 'center',
    gap: 6,
    paddingVertical: 6,
    borderRadius: 10,
  },
  tlOn: {
    backgroundColor: Color.surface,
  },
  tlText: {
    fontFamily: Font.medium,
    fontSize: 14,
    lineHeight: 18,
    color: '#DDDDDD',
  },
  notesbtn: {
    flexShrink: 0,
    marginLeft: 4,
    height: 44,
    minWidth: 96,
    paddingHorizontal: 16,
    borderRadius: 12,
    backgroundColor: Color.control,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  notesText: {
    fontFamily: Font.display,
    fontSize: 18,
    lineHeight: 23,
    paddingTop: 2,
    letterSpacing: 0.54,
    color: Color.white,
  },
  badge: {
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    paddingHorizontal: 5,
    backgroundColor: Color.violet,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeZero: { backgroundColor: '#3A3A42' },
  badgeText: {
    fontFamily: Font.bold,
    fontSize: 14,
    lineHeight: 18,
    color: Color.black,
  },
}));
