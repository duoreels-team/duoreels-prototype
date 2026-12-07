/**
 * Error and waiting states, shared by every screen:
 *  • <ErrorState onRetry/>  — a whole screen (or a big area) couldn't load: line + Try again.
 *  • <InlineError onRetry/> — one part of a screen couldn't load: one meta line + Try again link.
 *  • <WaitingToSend/>       — something made offline that goes up once you're back (yellow = waiting).
 * The toast variant for actions is toastError() in lib/errors.ts.
 */
import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { Icon } from '@/components/brand/icons';
import { MainButton } from '@/components/brand/ui';
import { Color, Font, MinTap, Space, Type, themed } from '@/constants/brand';
import { useOnline } from '@/lib/net';

type Retry = () => unknown;

function useRetry(onRetry: Retry) {
  const [busy, setBusy] = useState(false);
  const run = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await onRetry();
    } finally {
      setBusy(false);
    }
  };
  return [busy, run] as const;
}

export function ErrorState({
  title = 'Couldn’t load this',
  line,
  onRetry,
  style,
}: {
  title?: string;
  /** Defaults to an offline / generic line. */
  line?: string;
  onRetry: Retry;
  style?: StyleProp<ViewStyle>;
}) {
  const online = useOnline();
  const [busy, run] = useRetry(onRetry);
  return (
    <View style={[styles.full, style]} accessibilityLiveRegion="polite">
      <Text style={styles.title}>{title}</Text>
      <Text style={styles.line}>{line ?? (online ? 'Something went wrong · try again' : 'You’re offline · it loads when you’re back')}</Text>
      <MainButton label="Try again" loading={busy} onPress={run} style={styles.button} />
    </View>
  );
}

export function InlineError({ text, onRetry, style }: { text?: string; onRetry: Retry; style?: StyleProp<ViewStyle> }) {
  const online = useOnline();
  const [busy, run] = useRetry(onRetry);
  return (
    <View style={[styles.inline, style]}>
      <Text style={[styles.meta, { flex: 1 }]}>{text ?? (online ? 'Couldn’t load this' : 'You’re offline')}</Text>
      <Pressable accessibilityRole="button" onPress={run} hitSlop={8} style={styles.link}>
        {busy ? <ActivityIndicator color={Color.violet} /> : <Text style={styles.linkText}>Try again</Text>}
      </Pressable>
    </View>
  );
}

/** "Waiting to send" on a queued note / message / upload. `failed`: it was refused; tap to retry. */
export function WaitingToSend({ failed, onRetry, align = 'left' }: { failed?: boolean; onRetry?: () => void; align?: 'left' | 'right' }) {
  const body = (
    <View style={[styles.wait, align === 'right' && { alignSelf: 'flex-end' }]}>
      <Icon name={failed ? 'restart' : 'clock'} size={14} strokeWidth={2} color={Color.yellow} />
      <Text style={styles.waitText}>{failed ? 'Couldn’t send · tap to retry' : 'Waiting to send'}</Text>
    </View>
  );
  if (!failed || !onRetry) return body;
  return (
    <Pressable accessibilityRole="button" onPress={onRetry} hitSlop={8}>
      {body}
    </Pressable>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    full: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: Space.screenEdge, gap: 8, backgroundColor: Color.black },
    title: { ...Type.heading, lineHeight: 26, color: Color.white, textAlign: 'center' },
    line: { ...Type.body, color: Color.text2, textAlign: 'center' },
    button: { alignSelf: 'stretch', marginTop: Space.groups - 8 },
    inline: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8, paddingHorizontal: 14, minHeight: 52 },
    meta: { fontFamily: Font.semibold, fontSize: 14, lineHeight: 20, color: Color.meta },
    link: { minHeight: MinTap, minWidth: MinTap, alignItems: 'center', justifyContent: 'center' },
    linkText: { fontFamily: Font.semibold, fontSize: 14, lineHeight: 20, color: Color.violet },
    wait: { flexDirection: 'row', alignItems: 'center', gap: 5 },
    waitText: { fontFamily: Font.semibold, fontSize: 14, lineHeight: 18, color: Color.yellow },
  }),
);
