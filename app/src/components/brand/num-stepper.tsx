/**
 * − value + stepper where the value itself is typeable: tap the number, type your own,
 * it's checked when you're done (blur / done key). Used for price (money, cents allowed,
 * min $0) and rounds (whole numbers, min 1).
 */
import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { Icon } from '@/components/brand/icons';
import { Color, Font } from '@/constants/brand';
import { cents, MAX_PRICE, parseMoney, usd } from '@/lib/review';

export const MAX_ROUNDS = 20;

/** Typed whole number → clamped to [min, max]. Empty/junk → fallback. */
export function parseCount(text: string, fallback: number, min = 1, max = MAX_ROUNDS) {
  const digits = text.replace(/[^0-9]/g, '');
  if (!digits) return fallback;
  return Math.min(max, Math.max(min, parseInt(digits, 10)));
}

type Props = {
  value: number;
  onChange: (n: number) => void;
  /** money: $, cents, min 0, max 99999.99 · count: whole numbers, min 1, max MAX_ROUNDS. */
  kind: 'money' | 'count';
  step: number;
  /** Screen-reader labels, e.g. "Lower the price" / "Raise the price" / "Price". */
  lessLabel: string;
  moreLabel: string;
  valueLabel: string;
};

export function NumStepper({ value, onChange, kind, step, lessLabel, moreLabel, valueLabel }: Props) {
  const money = kind === 'money';
  const min = money ? 0 : 1;
  const max = money ? MAX_PRICE : MAX_ROUNDS;
  const clamp = (n: number) => Math.min(max, Math.max(min, money ? cents(n) : Math.round(n)));
  const [text, setText] = useState<string | null>(null);

  const done = () => {
    if (text === null) return;
    onChange(money ? parseMoney(text, value) : parseCount(text, value, min, max));
    setText(null);
  };

  return (
    <View style={styles.wrap}>
      <StepButton label={lessLabel} icon="minus" onPress={() => onChange(clamp(value - step))} />
      {text === null ? (
        <Pressable accessibilityRole="button" accessibilityLabel={`${valueLabel}: ${money ? usd(value) : value}. Tap to type`} hitSlop={7} onPress={() => setText(money ? String(cents(value)) : String(value))}>
          <Text style={styles.value}>{money ? usd(value) : value}</Text>
        </Pressable>
      ) : (
        <TextInput
          value={text}
          onChangeText={(t) => setText(money ? t.replace(/[^0-9.,]/g, '') : t.replace(/[^0-9]/g, ''))}
          onBlur={done}
          onSubmitEditing={done}
          autoFocus
          selectTextOnFocus
          keyboardType={money ? 'decimal-pad' : 'number-pad'}
          inputMode={money ? 'decimal' : 'numeric'}
          returnKeyType="done"
          maxLength={money ? 9 : 2}
          accessibilityLabel={valueLabel}
          selectionColor={Color.violet}
          keyboardAppearance="dark"
          style={[styles.value, styles.input]}
        />
      )}
      <StepButton label={moreLabel} icon="plus" onPress={() => onChange(clamp(value + step))} />
    </View>
  );
}

function StepButton({ icon, label, onPress }: { icon: 'plus' | 'minus'; label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={7} style={({ pressed }) => [styles.stepper, pressed && { backgroundColor: Color.controlPressed }]}>
      <Icon name={icon} size={16} strokeWidth={2} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  stepper: {
    width: 30,
    height: 30,
    borderRadius: 10,
    backgroundColor: Color.control,
    alignItems: 'center',
    justifyContent: 'center',
  },
  value: {
    minWidth: 44,
    textAlign: 'center',
    fontFamily: Font.mono,
    fontSize: 14,
    lineHeight: 20,
    color: Color.white,
  },
  input: { width: 72, paddingVertical: 0, borderBottomWidth: 1, borderBottomColor: Color.violet },
});
