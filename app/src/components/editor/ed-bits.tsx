/**
 * Small pieces shared by the editor screens and sheets (prototype 2edde01–5abbea3).
 * The accent is Color.violet, which is blue in the editor view — never hard-code blue.
 */
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { Icon, type IconName } from '@/components/brand/icons';
import { Color, Font, themed } from '@/constants/brand';

/** .crownc: 36 pt circle, accent 20 % behind an accent icon. */
export function CrownCircle({ icon, size = 18 }: { icon: IconName; size?: number }) {
  return (
    <View style={styles.crownc}>
      <View style={[StyleSheet.absoluteFill, styles.crowncTint]} />
      <Icon name={icon} size={size} color={Color.violet} />
    </View>
  );
}

/** .btn-sec: Control pill, 52 high, optional icon, Geist 15. */
export function SecButton({ label, icon, onPress, disabled, style }: { label: string; icon?: IconName; onPress: () => void; disabled?: boolean; style?: StyleProp<ViewStyle> }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.sec, pressed && { transform: [{ scale: 0.97 }] }, style]}>
      {icon && (
        <View style={{ marginRight: 4 }}>
          <Icon name={icon} size={18} color={disabled ? Color.meta : Color.white} />
        </View>
      )}
      <Text style={[styles.secText, disabled && { color: Color.meta }]} numberOfLines={1}>
        {label.toUpperCase()}
      </Text>
    </Pressable>
  );
}

/** .list: rounded group of rows. Surface on screens, Control (#2C2C30) inside sheets. */
export function List({ children, inSheet, style }: { children: ReactNode; inSheet?: boolean; style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.list, inSheet && { backgroundColor: Color.control }, style]}>{children}</View>;
}

/** .row: icon · title + meta · right side · chevron. */
export function Row({
  icon,
  left,
  title,
  sub,
  right,
  chevron = true,
  first,
  onPress,
  dim,
}: {
  icon?: IconName;
  left?: ReactNode;
  title: string;
  sub?: string;
  right?: ReactNode;
  chevron?: boolean;
  first?: boolean;
  onPress?: () => void;
  dim?: boolean;
}) {
  const body = (
    <>
      {left}
      {icon && <Icon name={icon} size={22} color={dim ? Color.meta : Color.white} />}
      <View style={styles.tx}>
        <Text style={[styles.rowTitle, dim && { color: Color.meta }]}>{title}</Text>
        {!!sub && <Text style={styles.meta}>{sub}</Text>}
      </View>
      {right}
      {onPress && chevron && <Icon name="chev" size={18} />}
    </>
  );
  if (!onPress) return <View style={[styles.row, !first && styles.rowLine]}>{body}</View>;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={title} onPress={onPress} style={({ pressed }) => [styles.row, !first && styles.rowLine, pressed && styles.rowPressed]}>
      {body}
    </Pressable>
  );
}

/** .linkbox: the link on one line (ellipsis) with a copy button. */
export function LinkBox({ text, onCopy }: { text: string; onCopy: () => void }) {
  return (
    <View style={styles.linkbox}>
      <Text style={styles.linkText} numberOfLines={1} ellipsizeMode="middle">
        {text}
      </Text>
      <Pressable accessibilityRole="button" accessibilityLabel="Copy link" onPress={onCopy} hitSlop={6} style={({ pressed }) => [styles.copy, pressed && { backgroundColor: Color.surface }]}>
        <Icon name="copy" size={18} />
      </Pressable>
    </View>
  );
}

export const edStyles = themed(() =>
  StyleSheet.create({
    t20: { fontFamily: Font.bold, fontSize: 20, lineHeight: 24, color: Color.white },
    t17: { fontFamily: Font.semibold, fontSize: 17, lineHeight: 21, color: Color.white },
    t15: { fontFamily: Font.regular, fontSize: 15, lineHeight: 21, color: Color.white },
    meta: { fontFamily: Font.regular, fontSize: 14, lineHeight: 20, color: Color.meta },
    lab: { fontFamily: Font.semibold, fontSize: 15, lineHeight: 20, color: Color.white },
    lbl: { fontFamily: Font.mono, fontSize: 13, lineHeight: 16, letterSpacing: 1.2, color: Color.meta, marginTop: 22, marginBottom: 8 },
    disp44: { fontFamily: Font.display, fontSize: 44, lineHeight: 46, color: Color.white },
    card: { backgroundColor: Color.surface, borderRadius: 16, padding: 16 },
    accent: { color: Color.violet },
  }),
);

const styles = themed(() =>
  StyleSheet.create({
    crownc: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
    crowncTint: { backgroundColor: Color.violet, opacity: 0.2 },
    // .btn-sec (one button system): 48 high, radius 12, Control, Big Shoulders 20 caps.
    sec: { height: 48, borderRadius: 12, backgroundColor: Color.control, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 12 },
    secText: { fontFamily: Font.display, fontSize: 20, lineHeight: 25, paddingTop: 2, letterSpacing: 0.6, color: Color.white },
    list: { backgroundColor: Color.surface, borderRadius: 12, overflow: 'hidden' },
    row: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, minHeight: 52 },
    rowLine: { borderTopWidth: 1, borderTopColor: '#2A2A2E' },
    rowPressed: { backgroundColor: '#26262A' },
    tx: { flex: 1, minWidth: 0 },
    rowTitle: { fontFamily: Font.semibold, fontSize: 15, lineHeight: 20, color: Color.white },
    meta: { fontFamily: Font.regular, fontSize: 14, lineHeight: 20, color: Color.meta, marginTop: 1 },
    linkbox: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 48, borderRadius: 12, backgroundColor: Color.control, paddingLeft: 14, paddingRight: 4 },
    linkText: { flex: 1, minWidth: 0, fontFamily: Font.mono, fontSize: 14, lineHeight: 18, color: Color.white },
    copy: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  }),
);
