/**
 * Small pieces the prototype reuses everywhere: tags, avatars, covers,
 * the slanted main button, section headers and list rows.
 */
import { Image } from 'expo-image';
import { useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View, type LayoutChangeEvent, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Defs, Line, LinearGradient as SvgGradient, Path, Polygon, Stop, Text as SvgText } from 'react-native-svg';

import { CLAP, Icon, PILL_INK, TIER_STOPS, type IconName, type PlanTier } from '@/components/brand/icons';
import { Color, Font } from '@/constants/brand';
import { isMe, person } from '@/lib/people';
import { usePendingPhoto } from '@/lib/my-photo';
import { useAuth } from '@/providers/auth-provider';
import { useViewRoleMaybe } from '@/providers/view-role';
import { FitBackdrop } from '@/components/brand/fit-backdrop';
import { useCover, mmss, type Project, type TagTone } from '@/lib/projects';

/* ---------- slanted shape (clip-path: polygon(s 0, 100% 0, calc(100% - s) 100%, 0 100%)) ---------- */

function SlantFill({ width, height, slant, color }: { width: number; height: number; slant: number; color: string }) {
  if (!width) return null;
  return (
    <Svg width={width} height={height} style={StyleSheet.absoluteFill} pointerEvents="none">
      <Polygon points={`${slant},0 ${width},0 ${width - slant},${height} 0,${height}`} fill={color} />
    </Svg>
  );
}

/* ---------- tag (.tag): one slanted label for the whole app ---------- */

/** Every tag leans the same way: 9 pt across for every 24 pt of height. */
const SLANT_PER_PT = 9 / 24;
/** Chips and segmented buttons lean like CSS skewX(-14deg): tan 14° across per pt of height. */
const CHIP_SLANT = Math.tan((14 * Math.PI) / 180);

/**
 * Segmented tabs (prototype .seg, Dec 2): one slanted outline, the options joined with no gap
 * and split by a single slanted line. The selected option is filled violet with black text,
 * and the lines next to it disappear. 32 pt high.
 * - default: full width, every option the same width (prototype `.seg`)
 * - fit: as wide as the words (prototype `width:fit-content`, Messages All / Unread)
 * - notes: the Notes sheet's tabs (prototype `.nseg`: as wide as the words, Geist Medium 15)
 */
export function Seg<T extends string>({
  options,
  value,
  onChange,
  height = 32,
  fit,
  notes,
  style,
}: {
  /** [value, label] or [value, label, icon before the label] */
  options: readonly (readonly [T, string] | readonly [T, string, IconName])[] | readonly T[];
  value: T;
  onChange: (v: T) => void;
  height?: number;
  fit?: boolean;
  notes?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const list = (options as readonly (T | readonly [T, string] | readonly [T, string, IconName])[]).map((o) =>
    typeof o === 'string' ? ([o, o, undefined] as const) : ([o[0], o[1], o[2]] as const),
  );
  const wide = !fit && !notes;
  const [w, setW] = useState(0);
  const [xs, setXs] = useState<number[]>([]);
  const s = height * CHIP_SLANT;
  const h = height;
  const sel = list.findIndex(([k]) => k === value);
  const ready = w > 0 && xs.length === list.length && xs.every((x) => x !== undefined);
  // left edge (top x, bottom x) of option i; the right edge of i is the left edge of i + 1
  const edge = (i: number): [number, number] => (i <= 0 ? [s, 0] : i >= list.length ? [w, w - s] : [xs[i] + s / 2, xs[i] - s / 2]);
  return (
    <View style={[styles.seg, wide && styles.segWide, { height }, style]} onLayout={(e: LayoutChangeEvent) => setW(e.nativeEvent.layout.width)}>
      {ready && (
        <Svg width={w} height={h} style={StyleSheet.absoluteFill} pointerEvents="none">
          <Polygon points={`${s + 0.5},0.5 ${w - 0.5},0.5 ${w - s - 0.5},${h - 0.5} 0.5,${h - 0.5}`} fill="none" stroke="#3A3A42" strokeWidth={1} />
          {sel >= 0 &&
            (() => {
              const [lt, lb] = edge(sel);
              const [rt, rb] = edge(sel + 1);
              return <Polygon points={`${lt},0 ${rt},0 ${rb},${h} ${lb},${h}`} fill={Color.violet} />;
            })()}
          {list.slice(1).map((_, j) => {
            // the line between option j and j + 1; hidden when either side is selected
            if (sel === j || sel === j + 1) return null;
            const [t, b] = edge(j + 1);
            return <Line key={j} x1={t} y1={0} x2={b} y2={h} stroke="#3A3A42" strokeWidth={1} />;
          })}
        </Svg>
      )}
      {list.map(([k, label, icon], i) => (
        <Pressable
          key={k}
          accessibilityRole="tab"
          accessibilityState={{ selected: value === k }}
          accessibilityLabel={label}
          onPress={() => onChange(k)}
          hitSlop={{ top: Math.max(0, (44 - height) / 2), bottom: Math.max(0, (44 - height) / 2) }}
          onLayout={(e: LayoutChangeEvent) => {
            const x = e.nativeEvent.layout.x;
            setXs((prev) => {
              const next = [...prev];
              next[i] = x;
              return next;
            });
          }}
          style={({ pressed }) => [styles.segBtn, wide && styles.segBtnWide, notes && styles.segBtnNotes, { height }, pressed && { opacity: 0.8 }]}>
          <View style={styles.segIn}>
            {icon && <Icon name={icon} size={12} color={value === k ? Color.black : Color.text2} />}
            <Text style={[styles.segText, notes && styles.segTextNotes, { color: value === k ? Color.black : Color.text2 }]} numberOfLines={1}>
              {label}
            </Text>
          </View>
        </Pressable>
      ))}
    </View>
  );
}

export type AnyTagTone = TagTone | 'svip' | 'glass';

const TAG_BG: Record<Exclude<AnyTagTone, 'svip'>, string> = {
  get violet() {
    return Color.violet; // blue in the editor view
  },
  yellow: Color.yellow,
  grey: Color.control,
  glass: 'rgba(0,0,0,0.6)', // over video (compare v2 | v3)
};

/**
 * The prototype's .tag: a parallelogram (top edge shifted right, both sides cut at the
 * same slant), Big Shoulders 14 caps, black text on the colour (white on grey / glass).
 * "svip" is the violet → blue gradient used for the SVIP plan.
 */
export function Tag({ label, tone, height = 20, style }: { label: string; tone: AnyTagTone; height?: number; style?: StyleProp<ViewStyle> }) {
  const [w, setW] = useState(0);
  const slant = height * SLANT_PER_PT;
  const light = tone === 'grey' || tone === 'glass';
  return (
    <View onLayout={(e: LayoutChangeEvent) => setW(e.nativeEvent.layout.width)} style={[styles.tag, { height, paddingHorizontal: Math.max(9, slant + 3) }, style]}>
      {w > 0 && (
        <Svg width={w} height={height} style={StyleSheet.absoluteFill} pointerEvents="none">
          {tone === 'svip' && (
            <Defs>
              <SvgGradient id="svipFill" x1="0" y1="0.4" x2="1" y2="0.6">
                <Stop offset="0" stopColor={Color.violet} />
                <Stop offset="1" stopColor={Color.blue} />
              </SvgGradient>
            </Defs>
          )}
          <Polygon points={`${slant},0 ${w},0 ${w - slant},${height} 0,${height}`} fill={tone === 'svip' ? 'url(#svipFill)' : TAG_BG[tone]} />
        </Svg>
      )}
      <Text style={[styles.tagText, light && { color: Color.white }]} numberOfLines={1}>
        {label.toUpperCase()}
      </Text>
    </View>
  );
}

/* ---------- chip (.chip): slanted outline, same angle as Tag ---------- */

/**
 * The prototype's .chip (2c64f23): a parallelogram leaning like CSS skewX(-14deg)
 * with a 1 pt #3A3A42 outline; selected = white outline over a 10% white fill, white text.
 * 32 pt high, Geist SemiBold 14.
 */
export function Chip({
  label,
  icon,
  iconSize = 16,
  on = false,
  onPress,
  height = 32,
  width,
  fontSize = 14,
  disabled,
  accessibilityLabel,
  style,
  children,
}: {
  label?: string;
  icon?: IconName;
  iconSize?: number;
  on?: boolean;
  onPress?: () => void;
  height?: number;
  width?: number;
  /** .chip is 14 px; some prototype chips set 13 px (e.g. Switch account). */
  fontSize?: number;
  disabled?: boolean;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
  children?: ReactNode;
}) {
  const [w, setW] = useState(width ?? 0);
  const slant = height * CHIP_SLANT;
  const fg = Color.white;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ selected: on, disabled: !!disabled }}
      disabled={disabled || !onPress}
      onPress={onPress}
      hitSlop={{ top: Math.max(0, (44 - height) / 2), bottom: Math.max(0, (44 - height) / 2) }}
      onLayout={(e: LayoutChangeEvent) => setW(e.nativeEvent.layout.width)}
      style={({ pressed }) => [styles.chip, { height, paddingHorizontal: 15 }, width !== undefined && { width, paddingHorizontal: 0 }, pressed && { opacity: 0.7 }, style]}>
      {w > 0 && (
        <Svg width={w} height={height} style={StyleSheet.absoluteFill} pointerEvents="none">
          <Polygon
            points={`${slant + 0.5},0.5 ${w - 0.5},0.5 ${w - slant - 0.5},${height - 0.5} 0.5,${height - 0.5}`}
            fill={on ? 'rgba(255,255,255,0.1)' : 'none'}
            stroke={on ? Color.white : '#3A3A42'}
            strokeWidth={1}
          />
        </Svg>
      )}
      {/* One row on top of the outline, so icons stay visible on a white (selected) chip. */}
      <View style={styles.chipRow}>
        {icon && <Icon name={icon} size={iconSize} color={fg} />}
        {label !== undefined && (
          <Text style={[styles.chipText, { color: fg }, fontSize !== 14 && { fontSize, lineHeight: fontSize + 4 }]} numberOfLines={1}>
            {label}
          </Text>
        )}
        {children}
      </View>
    </Pressable>
  );
}

/* ---------- avatar: coloured circle with the initial ---------- */

export function Avatar({ k, size = 24, ring, view }: { k: string; size?: number; ring?: string; view?: 'creator' | 'editor' }) {
  const { profile } = useAuth();
  const p = isMe(k) ? person('M') : person(k);
  // Creator and editor each have their own photo (029): show the one for the view you're in,
  // or the one asked for (Switch account lists both of your photos side by side).
  const viewNow = useViewRoleMaybe();
  const role = view ?? viewNow;
  const col = role === 'editor' && profile?.editor_avatar_url !== undefined ? 'editor_avatar_url' : 'avatar_url';
  const justPicked = usePendingPhoto(col);
  // "M" (or your own account id) is you: your photo (the one you just picked, while it
  // uploads) and your initial.
  const mine = isMe(k);
  // A real editor (their account id as the key, 017): their photo, else their initial.
  const photo = mine ? (justPicked ?? (col === 'editor_avatar_url' ? profile?.editor_avatar_url : profile?.avatar_url) ?? null) : (p.photo ?? null);
  const letter = mine ? (profile?.name?.trim()[0] ?? 'M').toUpperCase() : k.length > 1 ? (p.name[0] ?? 'E').toUpperCase() : k;
  return (
    // No ring on its own (2c64f23); stacked avatars get a 2 pt ring in the card colour.
    <View style={[styles.avatar, ring ? { width: size + 4, height: size + 4, borderRadius: (size + 4) / 2, backgroundColor: ring } : { margin: 0, backgroundColor: 'transparent' }]}>
      <View style={[styles.avatarFill, { width: size, height: size, borderRadius: size / 2, backgroundColor: p.color, overflow: 'hidden' }]}>
        {photo && <Image source={{ uri: photo }} style={StyleSheet.absoluteFill} contentFit="cover" />}
        {/* 13 is our smallest size, so the letter never goes below it. The 14 px dots in
            top bars have no letter, like the prototype (.topbar .av { font-size: 0 }). */}
        {size > 14 && !photo && (
          // Drawn with SVG so the letter sits exactly in the middle of the circle at every
          // size (Text boxes add font padding that pushes it off-centre on iOS).
          <Svg width={size} height={size} style={StyleSheet.absoluteFill} pointerEvents="none">
            <SvgText
              x="50%"
              y="50%"
              dy={letterSize(size) * 0.04}
              textAnchor="middle"
              alignmentBaseline="central"
              fontFamily={Font.bold}
              fontSize={letterSize(size)}
              fill={Color.black}>
              {letter}
            </SvgText>
          </Svg>
        )}
      </View>
    </View>
  );
}

function letterSize(size: number) {
  return Math.max(13, Math.round(size * 0.45));
}

export function AvatarStack({ keys, size = 24, ring = Color.surface }: { keys: string[]; size?: number; ring?: string }) {
  return (
    <View style={styles.avatarStack}>
      {keys.map((k, i) => (
        <View key={k + i} style={i > 0 && { marginLeft: -7 }}>
          <Avatar k={k} size={size} ring={keys.length > 1 ? ring : undefined} />
        </View>
      ))}
    </View>
  );
}

/* ---------- 3:4 cover with the time in the corner (.cv34) ---------- */

export function Cover34({ project, width, radius = 8, showTime = true, small }: { project: Project; width: number; radius?: number; showTime?: boolean; small?: boolean }) {
  const source = useCover(project);
  return (
    <View style={[styles.cover, { width, height: (width * 4) / 3, borderRadius: radius }]}>
      {/* The whole frame, any shape; a blurred copy fills the rest of the 3:4 box. */}
      <FitBackdrop source={source} />
      {source && <Image source={source} style={StyleSheet.absoluteFill} contentFit="contain" transition={150} />}
      {showTime && (
        <View style={[styles.cut, small && styles.cutSm]}>
          <Text style={styles.cutText}>{mmss(project.duration_seconds)}</Text>
        </View>
      )}
    </View>
  );
}

/* ---------- slanted main button (Home "+ New project") ---------- */

export function SlantButton({ label, icon, onPress }: { label: string; icon?: IconName; onPress: () => void }) {
  const [w, setW] = useState(0);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      onLayout={(e) => setW(e.nativeEvent.layout.width)}
      style={({ pressed }) => [styles.slantButton, pressed && { transform: [{ translateY: 1 }] }]}>
      {({ pressed }) => (
        <>
          <SlantFill width={w} height={48} slant={22} color={pressed ? Color.violetDeep : Color.violet} />
          {icon && <Icon name={icon} size={20} strokeWidth={2.6} color={pressed ? Color.white : Color.black} />}
          <Text style={[styles.slantText, pressed && { color: Color.white }]}>{label.toUpperCase()}</Text>
        </>
      )}
    </Pressable>
  );
}

/* ---------- prototype .btn-main: 48 high, radius 12, Big Shoulders 20 ---------- */

export function BigButton({
  label,
  onPress,
  disabled,
  loading,
  tone = 'violet',
  icon,
  style,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  loading?: boolean;
  tone?: 'violet' | 'control' | 'white';
  /** Optional 18 pt icon before the label (prototype .btn-sec svg). */
  icon?: IconName;
  style?: StyleProp<ViewStyle>;
}) {
  const bg = tone === 'violet' ? Color.violet : tone === 'white' ? Color.white : Color.control;
  const fg = tone === 'control' ? Color.white : Color.black;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled, busy: !!loading }}
      disabled={disabled || loading}
      onPress={onPress}
      style={({ pressed }) => [
        styles.big,
        { backgroundColor: bg },
        disabled && { backgroundColor: Color.control },
        pressed && (tone === 'violet' ? { backgroundColor: Color.violetDeep, transform: [{ translateY: 1 }] } : { transform: [{ scale: 0.97 }] }),
        style,
      ]}>
      {({ pressed }) =>
        loading ? (
          <ActivityIndicator color={tone === 'control' ? Color.white : Color.black} />
        ) : (
          <>
            {icon && (
              <View style={{ marginRight: 4 }}>
                <Icon name={icon} size={18} color={disabled ? Color.meta : pressed && tone === 'violet' ? Color.white : fg} />
              </View>
            )}
            <Text
              numberOfLines={1}
              style={[styles.bigText, { color: fg }, disabled && { color: Color.meta }, pressed && tone === 'violet' && { color: Color.white }]}>
              {label.toUpperCase()}
            </Text>
          </>
        )
      }
    </Pressable>
  );
}

/* ---------- section header: "IN PROGRESS · 7      See all ›" ---------- */

export function Section({ title, action, onAction, style }: { title: string; action?: string; onAction?: () => void; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[styles.sec, style]}>
      <Text style={styles.secText}>{title.toUpperCase()}</Text>
      {action && (
        <Pressable accessibilityRole="button" onPress={onAction} hitSlop={12}>
          <Text style={styles.secAction}>{action}</Text>
        </Pressable>
      )}
    </View>
  );
}

/* ---------- icon button (.ib: 40×40) ---------- */

export function IconButton({
  name,
  label,
  onPress,
  size = 24,
  color = Color.white,
  width = 40,
  style,
  children,
}: {
  name: IconName;
  label: string;
  onPress: () => void;
  size?: number;
  color?: string;
  width?: number;
  style?: StyleProp<ViewStyle>;
  children?: ReactNode;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={{ top: 2, bottom: 2, left: (44 - width) / 2 + 2, right: (44 - width) / 2 + 2 }}
      style={({ pressed }) => [styles.ib, { width }, pressed && { backgroundColor: Color.surface }, style]}>
      <Icon name={name} size={size} color={color} />
      {children}
    </Pressable>
  );
}

/* ---------- toggle (.toggle) ---------- */

export function Toggle({ on, onChange, label }: { on: boolean; onChange: (on: boolean) => void; label: string }) {
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityState={{ checked: on }}
      onPress={() => onChange(!on)}
      hitSlop={8}
      style={[styles.toggle, on && { backgroundColor: Color.violet }]}>
      <View style={[styles.knob, on && { transform: [{ translateX: 18 }] }]} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  vpill: { height: 20, paddingLeft: 7, paddingRight: 9, flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start' },
  vpillText: { fontFamily: Font.display, fontSize: 13, lineHeight: 16, paddingTop: 1, letterSpacing: 0.65 },
  tag: {
    alignSelf: 'flex-start',
    justifyContent: 'center',
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    alignSelf: 'flex-start',
  },
  chipRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 },
  chipText: {
    flexShrink: 1,
    fontFamily: Font.semibold,
    fontSize: 14,
    lineHeight: 18,
  },
  tagText: {
    fontFamily: Font.display,
    fontSize: 14,
    lineHeight: 18,
    paddingTop: 1,
    letterSpacing: 0.56,
    color: Color.black,
  },
  // The black ring (box-shadow 0 0 0 2px #000) sits outside the avatar without taking space.
  avatar: {
    margin: -2,
    backgroundColor: Color.black,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarFill: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Centred exactly: line box = font size, no extra font padding (Android), centred by flex.
  // prototype .seg: 4 pt in from each side (where the slanted outline starts), 14 pt inside each option
  seg: { flexDirection: 'row', alignSelf: 'flex-start', paddingHorizontal: 4 },
  segWide: { alignSelf: 'stretch' },
  segBtn: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14 },
  segBtnWide: { flex: 1 },
  segBtnNotes: { paddingHorizontal: 16 },
  segIn: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  segText: { fontFamily: Font.semibold, fontSize: 14, lineHeight: 18 },
  segTextNotes: { fontFamily: Font.medium, fontSize: 15, lineHeight: 20 },
  avatarStack: {
    flexDirection: 'row',
  },
  cover: {
    overflow: 'hidden',
    backgroundColor: Color.surface,
  },
  cut: {
    position: 'absolute',
    left: 4,
    bottom: 4,
    height: 20,
    paddingHorizontal: 5,
    borderRadius: 5,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'center',
  },
  // .cv34.sm .cut: tucked into the corner of the 48 pt list covers.
  cutSm: { left: 3, bottom: 3, height: 18, paddingHorizontal: 4, borderRadius: 4 },
  cutText: {
    fontFamily: Font.mono,
    fontSize: 13,
    lineHeight: 16,
    color: Color.white,
  },
  slantButton: {
    height: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  slantText: {
    fontFamily: Font.display,
    fontSize: 20,
    lineHeight: 25,
    paddingTop: 2,
    letterSpacing: 0.6,
    color: Color.black,
  },
  big: {
    height: 48,
    borderRadius: 12,
    paddingHorizontal: 12,
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bigText: {
    fontFamily: Font.display,
    fontSize: 20,
    lineHeight: 25,
    paddingTop: 2,
    letterSpacing: 0.6,
  },
  sec: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 22,
    marginBottom: 10,
  },
  secText: {
    fontFamily: Font.semibold,
    fontSize: 14,
    lineHeight: 20,
    letterSpacing: 1.4,
    color: Color.meta,
  },
  secAction: {
    fontFamily: Font.semibold,
    fontSize: 14,
    lineHeight: 20,
    color: Color.white,
  },
  ib: {
    height: 40,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toggle: {
    width: 46,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#3A3A42',
    padding: 3,
  },
  knob: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: Color.white,
  },
});

/* ---------- VIP / SVIP pill (week 12): slanted like our tags, diagonal plan gradient, mini clapper ---------- */
let pillN = 0;
export function VipPill({ tier }: { tier: PlanTier }) {
  const [id] = useState(() => `vpill${tier}${pillN++ % 1000}`);
  const [w, setW] = useState(0);
  const ink = PILL_INK[tier];
  const h = 20;
  // CSS linear-gradient(135deg, …) on a w×h box: the gradient line runs through the centre at 45°,
  // (w + h) / √2 long, so the top-left corner is 0 and the bottom-right corner is 1.
  const q = (w + h) / 4;
  return (
    <View style={styles.vpill} onLayout={(e: LayoutChangeEvent) => setW(e.nativeEvent.layout.width)}>
      {w > 0 && (
        <Svg width={w} height={h} style={StyleSheet.absoluteFill}>
          <Defs>
            <SvgGradient id={id} gradientUnits="userSpaceOnUse" x1={w / 2 - q} y1={h / 2 - q} x2={w / 2 + q} y2={h / 2 + q}>
              {TIER_STOPS[tier].map(([c, o]) => (
                <Stop key={o} offset={o} stopColor={c} />
              ))}
            </SvgGradient>
          </Defs>
          <Polygon points={`5,0 ${w},0 ${w - 5},${h} 0,${h}`} fill={`url(#${id})`} />
        </Svg>
      )}
      <Svg width={12} height={12} viewBox="0 0 32 32">
        <Path d={CLAP.arm} fill={ink} />
        <Path d={CLAP.bar} fill={ink} />
        <Path d={CLAP.body} fill={ink} />
      </Svg>
      <Text style={[styles.vpillText, { color: ink }]}>{tier === 'svip' ? 'SVIP' : 'VIP'}</Text>
    </View>
  );
}
