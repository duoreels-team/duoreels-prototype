import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { CODE_LENGTH, CodeBoxes, type CodeBoxesHandle } from '@/components/brand/code-boxes';
import { AgreeRow, type AgreeRowHandle } from '@/components/legal/agree-row';
import { FieldLabel, MainButton, Notice, ScreenTitle, TextField, TopBar } from '@/components/brand/ui';
import { Color, Font, Space, Type, themed } from '@/constants/brand';
import { useAgreedTick } from '@/lib/terms';
import { useAuth } from '@/providers/auth-provider';

// Supabase only lets you ask for a new code once every 60 seconds.
const RESEND_SECONDS = 60;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function mmss(total: number) {
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

export default function SignInWithEmailScreen() {
  const { sendCode, verifyCode } = useAuth();

  const [email, setEmail] = useState('');
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [busy, setBusy] = useState<'send' | 'verify' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const codeInput = useRef<CodeBoxesHandle>(null);
  // Ticked on Welcome already? It stays ticked here.
  const [agreed] = useAgreedTick();
  const agreeRow = useRef<AgreeRowHandle>(null);
  const nudge = () => agreeRow.current?.nudge();

  const emailValid = EMAIL_PATTERN.test(email.trim());
  const codeSent = sentTo !== null && sentTo === email.trim().toLowerCase();
  const codeComplete = code.length === CODE_LENGTH;

  // Count down to "Resend".
  useEffect(() => {
    if (secondsLeft <= 0) return;
    const timer = setTimeout(() => setSecondsLeft((s) => s - 1), 1000);
    return () => clearTimeout(timer);
  }, [secondsLeft]);

  async function send() {
    if (!emailValid || busy) return;
    if (!agreed) return nudge();
    setBusy('send');
    setError(null);
    const problem = await sendCode(email);
    setBusy(null);
    if (problem) {
      setError(problem);
      return;
    }
    setSentTo(email.trim().toLowerCase());
    setCode('');
    setSecondsLeft(RESEND_SECONDS);
    setTimeout(() => codeInput.current?.focus(), 50);
  }

  async function verify(value = code) {
    if (value.length !== CODE_LENGTH || busy || !sentTo) return;
    if (!agreed) return nudge();
    setBusy('verify');
    setError(null);
    const problem = await verifyCode(sentTo, value);
    setBusy(null);
    if (problem) {
      setError(problem);
      setCode('');
      codeInput.current?.focus();
    }
    // On success the app moves on by itself: Home, or Set up your profile the first time.
  }

  function onCodeChange(digits: string) {
    setCode(digits);
    if (error) setError(null);
    if (digits.length === CODE_LENGTH) {
      setTimeout(() => verify(digits), 350);
    }
  }

  return (
    <View style={styles.container}>
      <StatusBar style="light" />
      <SafeAreaView style={styles.flex} edges={['top', 'bottom']}>
        <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <TopBar />
          <ScrollView style={styles.flex} contentContainerStyle={styles.pad} keyboardShouldPersistTaps="handled">
            <ScreenTitle>Sign in with email</ScreenTitle>

            <FieldLabel>Email</FieldLabel>
            <TextField
              value={email}
              onChangeText={(text) => {
                setEmail(text);
                if (error) setError(null);
              }}
              placeholder="you@example.com"
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="email"
              keyboardType="email-address"
              textContentType="emailAddress"
              returnKeyType="send"
              onSubmitEditing={send}
              autoFocus
              accessibilityLabel="Email"
            />

            {codeSent && (
              <>
                <FieldLabel>Code</FieldLabel>
                <Text style={styles.sentLine}>We sent a 6-digit code to {sentTo}.</Text>

                <CodeBoxes ref={codeInput} value={code} onChange={onCodeChange} />

                <View style={styles.resendRow}>
                  {secondsLeft > 0 ? (
                    <Text style={styles.meta}>
                      Resend in <Text style={styles.mono}>{mmss(secondsLeft)}</Text>
                    </Text>
                  ) : (
                    <Pressable accessibilityRole="button" onPress={send} hitSlop={12} disabled={busy !== null}>
                      <Text style={styles.resend}>{busy === 'send' ? 'Sending…' : 'Resend code'}</Text>
                    </Pressable>
                  )}
                </View>
              </>
            )}

            {error && (
              <View style={styles.errorRow}>
                <Notice tone="warn">{error}</Notice>
              </View>
            )}
          </ScrollView>

          <View style={styles.footer}>
            <AgreeRow ref={agreeRow} />
            {codeSent ? (
              <MainButton label="Sign in" onPress={() => verify()} disabled={!codeComplete || !agreed} loading={busy === 'verify'} onDisabledPress={codeComplete ? nudge : undefined} />
            ) : (
              <MainButton label="Send code" onPress={send} disabled={!emailValid || !agreed} loading={busy === 'send'} onDisabledPress={emailValid ? nudge : undefined} />
            )}
          </View>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Color.black,
  },
  flex: {
    flex: 1,
  },
  pad: {
    paddingHorizontal: Space.screenEdge,
    paddingBottom: Space.groups,
  },
  sentLine: {
    ...Type.label,
    fontFamily: Font.regular,
    color: Color.meta,
    marginTop: -2,
    marginBottom: 10,
  },
  resendRow: {
    marginTop: 12,
    minHeight: 20,
  },
  meta: {
    ...Type.label,
    fontFamily: Font.regular,
    color: Color.meta,
  },
  mono: {
    ...Type.mono,
    color: Color.meta,
  },
  resend: {
    ...Type.label,
    color: Color.violet,
  },
  errorRow: {
    marginTop: 16,
  },
  footer: {
    gap: Space.base,
    paddingHorizontal: Space.screenEdge,
    paddingTop: Space.base,
    paddingBottom: Space.screenEdge,
  },
}));
