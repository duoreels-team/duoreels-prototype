/**
 * The six code boxes (sign-in, and confirming "Delete account"). One hidden input drives the
 * boxes: typing fills the next box, backspace clears the last. Tap the boxes to type.
 */
import { forwardRef, useImperativeHandle, useRef } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View, type TextInputInstance } from 'react-native';

import { Color, Font, Space, themed } from '@/constants/brand';

export const CODE_LENGTH = 6;

export type CodeBoxesHandle = { focus: () => void };

export const CodeBoxes = forwardRef<CodeBoxesHandle, { value: string; onChange: (digits: string) => void; autoFocus?: boolean; inSheet?: boolean }>(
  function CodeBoxes({ value, onChange, autoFocus, inSheet }, ref) {
    const input = useRef<TextInputInstance>(null);
    useImperativeHandle(ref, () => ({ focus: () => input.current?.focus() }), []);
    const complete = value.length === CODE_LENGTH;
    return (
      <>
        <Pressable onPress={() => input.current?.focus()} accessibilityLabel={`Code, ${value.length} of ${CODE_LENGTH} digits entered`} style={styles.codeRow}>
          {Array.from({ length: CODE_LENGTH }, (_, i) => {
            const digit = value[i] ?? '';
            const active = i === Math.min(value.length, CODE_LENGTH - 1) && !complete;
            return (
              <View key={i} style={[styles.codeBox, inSheet && styles.codeBoxSheet, digit !== '' && styles.codeBoxFilled, active && styles.codeBoxActive]}>
                <Text style={styles.codeDigit}>{digit}</Text>
              </View>
            );
          })}
        </Pressable>
        <TextInput
          ref={input}
          value={value}
          onChangeText={(text) => onChange(text.replace(/\D/g, '').slice(0, CODE_LENGTH))}
          keyboardType="number-pad"
          textContentType="oneTimeCode"
          autoComplete="one-time-code"
          maxLength={CODE_LENGTH}
          autoFocus={autoFocus}
          caretHidden
          style={styles.hiddenInput}
          importantForAccessibility="no"
        />
      </>
    );
  },
);

const styles = themed(() =>
  StyleSheet.create({
    codeRow: { flexDirection: 'row', gap: Space.base, marginTop: 4 },
    codeBox: {
      flex: 1,
      maxWidth: 48,
      height: 58,
      borderRadius: 8,
      backgroundColor: Color.surface,
      borderWidth: 1.5,
      borderColor: Color.control,
      alignItems: 'center',
      justifyContent: 'center',
    },
    // Sheets are Surface already: the boxes sit on Control there.
    codeBoxSheet: { backgroundColor: Color.control, borderColor: Color.controlPressed },
    codeBoxFilled: { borderColor: Color.white },
    codeBoxActive: { borderColor: Color.violet },
    codeDigit: { fontFamily: Font.semibold, fontSize: 22, lineHeight: 28, color: Color.white },
    hiddenInput: { position: 'absolute', width: 1, height: 1, opacity: 0 },
  }),
);
