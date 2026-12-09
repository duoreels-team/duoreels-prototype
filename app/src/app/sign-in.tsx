import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Linking, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { CODE_LENGTH, CodeBoxes, type CodeBoxesHandle } from '@/components/brand/code-boxes';
import { AgreeRow, type AgreeRowHandle } from '@/components/legal/agree-row';
import { FieldLabel, MainButton, Notice, ScreenTitle, TextField, TopBar } from '@/components/brand/ui';
import { Color, Font, Space, Type, themed } from '@/constants/brand';
import { useAgreedTick } from '@/lib/terms';
import { useAuth } from '@/providers/auth-provider';
import { supabase } from '@/lib/supabase';
import Svg, { Path } from 'react-native-svg';

// Supabase only lets you ask for a new code once every 60 seconds.
const RESEND_SECONDS = 60;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function mmss(total: number) {
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

export default function SignInWithEmailScreen() {
  const { sendCode, verifyCode } = useAuth();

  // Web: "Email me the link" from the phone brings ?email=… so it's already filled in.
  const [email, setEmail] = useState(() => (Platform.OS === 'web' && typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('email') ?? '' : ''));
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
  // Web: Google / Apple, when they're switched on in Supabase (Auth › Providers).
  const [providers, setProviders] = useState<{ google?: boolean; apple?: boolean }>({});
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
    const key = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    if (!url || !key) return;
    fetch(`${url}/auth/v1/settings`, { headers: { apikey: key } })
      .then((r) => r.json())
      .then((j) => setProviders({ google: !!j?.external?.google, apple: !!j?.external?.apple }))
      .catch(() => {});
  }, []);

  async function oauth(provider: 'google' | 'apple') {
    const name = provider === 'google' ? 'Google' : 'Apple';
    if (!providers[provider]) {
      setError(`${name} sign-in isn't switched on yet. Use your email for now.`);
      return;
    }
    setError(null);
    const { error: e } = await supabase.auth.signInWithOAuth({
      provider,
      options: { redirectTo: window.location.origin + window.location.pathname },
    });
    if (e) setError(e.message);
  }

  const emailValid = EMAIL_PATTERN.test(email.trim());
  const codeSent = sentTo !== null && sentTo === email.trim().toLowerCase();
  const codeComplete = code.length === CODE_LENGTH;
  const web = Platform.OS === 'web';
  // Phone: the "I agree" tick must be on. Web: the line under the button says what continuing means.
  const ok = web || agreed;

  // Count down to "Resend".
  useEffect(() => {
    if (secondsLeft <= 0) return;
    const timer = setTimeout(() => setSecondsLeft((s) => s - 1), 1000);
    return () => clearTimeout(timer);
  }, [secondsLeft]);

  async function send() {
    if (!emailValid || busy) return;
    if (!ok) return nudge();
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
    if (!ok) return nudge();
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

  const actions = web ? (
    <View style={styles.webActions}>
      {codeSent ? (
        <MainButton label="Sign in" onPress={() => verify()} disabled={!codeComplete} loading={busy === 'verify'} />
      ) : (
        <MainButton label="Send code" onPress={send} disabled={!emailValid} loading={busy === 'send'} />
      )}
      <Text style={styles.webTerms}>
        By continuing you agree to the{' '}
        <Text style={styles.webLink} onPress={() => Linking.openURL('https://duoreels.app/terms')}>Terms</Text>
        {' '}and{' '}
        <Text style={styles.webLink} onPress={() => Linking.openURL('https://duoreels.app/privacy')}>Privacy Policy</Text>.
      </Text>
    </View>
  ) : (
    <View style={styles.footer}>
      <AgreeRow ref={agreeRow} />
      {codeSent ? (
        <MainButton label="Sign in" onPress={() => verify()} disabled={!codeComplete || !agreed} loading={busy === 'verify'} onDisabledPress={codeComplete ? nudge : undefined} />
      ) : (
        <MainButton label="Send code" onPress={send} disabled={!emailValid || !agreed} loading={busy === 'send'} onDisabledPress={emailValid ? nudge : undefined} />
      )}
    </View>
  );

  return (
    <View style={[styles.container, web && styles.webContainer]}>
      <StatusBar style="light" />
      <SafeAreaView style={styles.flex} edges={['top', 'bottom']}>
        <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          {Platform.OS === 'web' ? <View style={styles.webTop} /> : <TopBar />}
          <ScrollView style={styles.flex} contentContainerStyle={web ? [styles.pad, styles.webPad] : styles.pad} keyboardShouldPersistTaps="handled">
            <ScreenTitle>{Platform.OS === 'web' ? 'Log in to Duoreels' : 'Sign in with email'}</ScreenTitle>
            {Platform.OS === 'web' && (
              <>
                <Text style={styles.webIntro}>Same account as your Duoreels app.</Text>
                <Pressable accessibilityRole="button" onPress={() => oauth('google')} style={({ hovered }: { hovered?: boolean }) => [styles.oauth, hovered && styles.oauthHover]}>
                  <GoogleMark />
                  <Text style={styles.oauthText}>Continue with Google</Text>
                </Pressable>
                <Pressable accessibilityRole="button" onPress={() => oauth('apple')} style={({ hovered }: { hovered?: boolean }) => [styles.oauth, hovered && styles.oauthHover]}>
                  <AppleMark />
                  <Text style={styles.oauthText}>Continue with Apple</Text>
                </Pressable>
                <View style={styles.orRow}>
                  <View style={styles.orLine} />
                  <Text style={styles.orText}>or use email</Text>
                  <View style={styles.orLine} />
                </View>
              </>
            )}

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
            {web && actions}
          </ScrollView>

          {!web && actions}
        </KeyboardAvoidingView>
      </SafeAreaView>
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  webTop: { height: 8 },
  webIntro: { ...Type.body, color: Color.text2, marginTop: 8, marginBottom: 20 },
  oauth: { height: 46, borderRadius: 12, backgroundColor: Color.control, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, marginBottom: 10 },
  oauthHover: { backgroundColor: Color.controlPressed },
  oauthG: { fontFamily: Font.bold, fontSize: 16, color: Color.white, width: 18, textAlign: 'center' },
  oauthText: { fontFamily: Font.semibold, fontSize: 15, color: Color.white },
  orRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 8, marginBottom: 4 },
  orLine: { flex: 1, height: 1, backgroundColor: '#2C2C30' },
  orText: { fontFamily: Font.regular, fontSize: 13, color: Color.meta },
  webPad: { paddingTop: 28 },
  webContainer: { backgroundColor: 'transparent' },
  webActions: { marginTop: 24 },
  webTerms: { ...Type.label, fontFamily: Font.regular, color: Color.meta, textAlign: 'center', marginTop: 14 },
  webLink: { color: Color.white, textDecorationLine: 'underline' },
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

function GoogleMark() {
  return (
    <Svg width={18} height={18} viewBox="0 0 48 48">
      <Path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <Path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <Path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <Path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </Svg>
  );
}

function AppleMark() {
  return (
    <Svg width={18} height={18} viewBox="0 0 24 24">
      <Path fill="#FFFFFF" d="M16.37 12.73c-.03-2.6 2.12-3.85 2.22-3.91-1.21-1.77-3.1-2.01-3.77-2.04-1.6-.16-3.13.95-3.94.95-.82 0-2.07-.93-3.4-.9-1.75.03-3.36 1.02-4.26 2.58-1.82 3.15-.46 7.81 1.3 10.37.87 1.25 1.9 2.65 3.25 2.6 1.31-.05 1.8-.84 3.38-.84 1.57 0 2.02.84 3.4.81 1.4-.02 2.29-1.27 3.15-2.53.99-1.45 1.4-2.86 1.42-2.93-.03-.01-2.72-1.04-2.75-4.16zM13.78 5.1c.72-.87 1.2-2.08 1.07-3.29-1.03.04-2.29.69-3.03 1.56-.66.77-1.25 2-1.09 3.18 1.15.09 2.33-.58 3.05-1.45z" />
    </Svg>
  );
}
