import { router } from 'expo-router';
import { forwardRef, useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextInputInstance,
  type TextInputProps,
  type ViewStyle,
} from 'react-native';

import { Color, Font, MinTap, Radius, Space, Type, themed } from '@/constants/brand';

// Icons: unified Duoreels set, same names as the prototype (see ./icons.tsx)
import { Icon } from './icons';

export { Icon };
export type { IconName } from './icons';


/* ---------- top bar with back chevron (.topbar + .ib) ---------- */

export function TopBar({ onBack }: { onBack?: () => void }) {
  return (
    <View style={styles.topbar}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Back"
        hitSlop={4}
        onPress={onBack ?? (() => (router.canGoBack() ? router.back() : router.replace('/welcome')))}
        style={({ pressed }) => [styles.iconButton, pressed && styles.iconButtonPressed]}>
        <Icon name="back" />
      </Pressable>
    </View>
  );
}

/* ---------- screen title (Geist Bold 28) ---------- */

export function ScreenTitle({ children }: { children: ReactNode }) {
  return (
    <Text style={styles.title} accessibilityRole="header">
      {children}
    </Text>
  );
}

/* ---------- field label (.lbl): Geist SemiBold 14 caps, grey ---------- */

export function FieldLabel({ children }: { children: string }) {
  return <Text style={styles.label}>{children.toUpperCase()}</Text>;
}

/* ---------- dark input (.field): Surface, radius 8, 50 high, violet border when focused ---------- */

export const TextField = forwardRef<TextInputInstance, TextInputProps>(function TextField({ style, onFocus, onBlur, ...props }, ref) {
  const [focused, setFocused] = useState(false);
  return (
    <TextInput
      ref={ref}
      placeholderTextColor={Color.meta}
      selectionColor={Color.violet}
      keyboardAppearance="dark"
      {...props}
      onFocus={(e) => {
        setFocused(true);
        onFocus?.(e);
      }}
      onBlur={(e) => {
        setFocused(false);
        onBlur?.(e);
      }}
      style={[styles.input, focused && styles.inputFocused, style]}
    />
  );
});

/* ---------- main button (.btn-main, one button system): violet, radius 12, 48 high, Big Shoulders 20 caps ---------- */

export function MainButton({
  label,
  onPress,
  disabled,
  loading,
  style,
  onDisabledPress,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  loading?: boolean;
  style?: StyleProp<ViewStyle>;
  /** Still answer a tap while disabled (e.g. shake the "I agree" tick that's missing). */
  onDisabledPress?: () => void;
}) {
  const nudgeable = !!disabled && !loading && !!onDisabledPress;
  const off = (disabled || loading) && !nudgeable;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled, busy: !!loading }}
      disabled={off}
      onPress={nudgeable ? onDisabledPress : onPress}
      style={({ pressed }) => [
        styles.mainButton,
        disabled && styles.mainButtonDisabled,
        pressed && !disabled && styles.mainButtonPressed,
        style,
      ]}>
      {({ pressed }) =>
        loading ? (
          <ActivityIndicator color={disabled ? Color.disabledText : Color.black} />
        ) : (
          <Text style={[styles.mainButtonText, disabled && styles.mainButtonTextDisabled, pressed && !disabled && styles.mainButtonTextPressed]}>
            {label.toUpperCase()}
          </Text>
        )
      }
    </Pressable>
  );
}

/* ---------- one-line status / error message ---------- */

export function Notice({ children, tone = 'meta' }: { children: ReactNode; tone?: 'meta' | 'warn' }) {
  return (
    <Text accessibilityLiveRegion="polite" style={[styles.notice, tone === 'warn' && styles.noticeWarn]}>
      {children}
    </Text>
  );
}

const styles = themed(() => StyleSheet.create({
  topbar: {
    height: 54,
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 6,
  },
  iconButton: {
    width: MinTap,
    height: MinTap,
    borderRadius: Radius.input,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconButtonPressed: {
    backgroundColor: Color.surface,
  },
  title: {
    ...Type.title,
    lineHeight: 32,
    color: Color.white,
  },
  label: {
    fontFamily: Font.semibold,
    fontSize: 14,
    lineHeight: 20,
    letterSpacing: 1.4,
    color: Color.meta,
    marginTop: 20,
    marginBottom: Space.base,
  },
  input: {
    height: 50,
    borderRadius: 8,
    backgroundColor: Color.surface,
    borderWidth: 1.5,
    borderColor: 'transparent',
    paddingHorizontal: 14,
    color: Color.white,
    fontFamily: Font.regular,
    fontSize: 15,
  },
  inputFocused: {
    borderColor: Color.violet,
  },
  mainButton: {
    height: 48,
    borderRadius: 12,
    paddingHorizontal: 12,
    backgroundColor: Color.violet,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mainButtonPressed: {
    backgroundColor: Color.violetDeep,
    transform: [{ translateY: 1 }],
  },
  mainButtonDisabled: {
    backgroundColor: Color.control,
  },
  mainButtonText: {
    fontFamily: Font.display,
    fontSize: 20,
    lineHeight: 25,
    paddingTop: 2,
    letterSpacing: 0.6,
    color: Color.black,
  },
  mainButtonTextPressed: {
    color: Color.white,
  },
  mainButtonTextDisabled: {
    color: Color.disabledText,
  },
  notice: {
    ...Type.label,
    fontFamily: Font.regular,
    color: Color.meta,
  },
  // No red in our palette: problems are shown in white so they stand out from grey meta text.
  noticeWarn: {
    color: Color.white,
  },
}));
