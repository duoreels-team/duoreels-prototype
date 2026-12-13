/**
 * Log in / Create account (like most apps): email + password, with "Email me a code" and
 * "Forgot password?" as the other ways in. One screen, five steps:
 *   login   → [Password | Email code] email + password · Forgot password? · Create an account
 *   signup  → email + password (8+) · agree to the Terms · Create account
 *   code    → [Password | Email code] email → 6-digit code, no password needed
 *   verify  → 6-digit code from the email (a new account, or a password reset)
 *   newpass → choose a new password after a reset code
 * Google / Apple on the web only show once they're set up for the web (EXPO_PUBLIC_WEB_OAUTH,
 * e.g. "google,apple"); the iPhone has Apple on Welcome. Signed in, the app moves on by itself.
 */
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Linking, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import { CODE_LENGTH, CodeBoxes, type CodeBoxesHandle } from '@/components/brand/code-boxes';
import { Icon } from '@/components/brand/icons';
import { Chip } from '@/components/brand/bits';
import { FieldLabel, MainButton, Notice, ScreenTitle, TextField, TopBar } from '@/components/brand/ui';
import { AgreeRow, type AgreeRowHandle } from '@/components/legal/agree-row';
import { Color, Font, Space, Type, themed } from '@/constants/brand';
import { supabase } from '@/lib/supabase';
import { useAgreedTick } from '@/lib/terms';
import { friendlyAuthError, useAuth } from '@/providers/auth-provider';

// Supabase only lets you ask for a new code once every 60 seconds.
const RESEND_SECONDS = 60;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD = 8;
/** Google / Apple on the web need their own web setup (Google client, Apple Services ID); listed here once done. */
const WEB_OAUTH = (process.env.EXPO_PUBLIC_WEB_OAUTH ?? '').split(',').map((x) => x.trim());

type Step = 'login' | 'signup' | 'code' | 'forgot' | 'verify' | 'newpass';
type VerifyKind = 'signup' | 'recovery' | 'email';

function mmss(total: number) {
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

/** Plain words for password sign-in problems (the rest go through friendlyAuthError). */
function passwordError(e: { message?: string; status?: number; code?: string } | null) {
  if (!e) return null;
  const m = (e.message ?? '').toLowerCase();
  if (m.includes('invalid login credentials')) return 'That email and password don’t match. Joined with an email code before? That account has no password yet: log in with a code, then set one in Me › Password.';
  if (m.includes('email not confirmed')) return 'Confirm your email first: we sent you a code.';
  if (m.includes('already registered') || m.includes('already been registered')) return 'This email already has a Duoreels account. Log in instead.';
  if (m.includes('password should be') || m.includes('weak')) return `Choose a password with at least ${MIN_PASSWORD} characters.`;
  return friendlyAuthError(e);
}

export default function SignInWithEmailScreen() {
  const { sendCode, verifyCode } = useAuth();
  const web = Platform.OS === 'web';

  // Web, from "Email me the link" on the phone (?email=…): that email has a code, so start there.
  const [step, setStep] = useState<Step>(() => (web && typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('email') ? 'code' : 'login'));
  // Web: "Email me the link" from the phone brings ?email=… so it's already filled in.
  const [email, setEmail] = useState(() => (web && typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('email') ?? '' : ''));
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [code, setCode] = useState('');
  const [verifyKind, setVerifyKind] = useState<VerifyKind>('email');
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  // After a failed sign-up / log-in: quick ways out (Log in · Email me a code · Reset password).
  const [ways, setWays] = useState<('login' | 'code' | 'reset')[]>([]);
  const codeInput = useRef<CodeBoxesHandle>(null);
  // Ticked on Welcome already? It stays ticked here. Needed to create an account.
  const [agreed] = useAgreedTick();
  const agreeRow = useRef<AgreeRowHandle>(null);
  const nudge = () => agreeRow.current?.nudge();

  // Web: Google / Apple, when they're switched on in Supabase (Auth › Providers).
  const [providers, setProviders] = useState<{ google?: boolean; apple?: boolean }>({});
  useEffect(() => {
    if (!web) return;
    const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
    const key = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    if (!url || !key) return;
    fetch(`${url}/auth/v1/settings`, { headers: { apikey: key } })
      .then((r) => r.json())
      .then((j) => setProviders({ google: !!j?.external?.google && WEB_OAUTH.includes('google'), apple: !!j?.external?.apple && WEB_OAUTH.includes('apple') }))
      .catch(() => {});
  }, [web]);

  useEffect(() => {
    if (secondsLeft <= 0) return;
    const timer = setTimeout(() => setSecondsLeft((s) => s - 1), 1000);
    return () => clearTimeout(timer);
  }, [secondsLeft]);

  const mail = email.trim().toLowerCase();
  const emailValid = EMAIL_PATTERN.test(mail);
  const pwValid = password.length >= MIN_PASSWORD;
  const go = (s: Step) => {
    setStep(s);
    setError(null);
    setInfo(null);
    setWays([]);
    setCode('');
  };

  async function oauth(provider: 'google' | 'apple') {
    const name = provider === 'google' ? 'Google' : 'Apple';
    if (!providers[provider]) return setError(`${name} sign-in isn't switched on yet. Use your email for now.`);
    setError(null);
    const { error: e } = await supabase.auth.signInWithOAuth({ provider, options: { redirectTo: window.location.origin + window.location.pathname } });
    if (e) setError(e.message);
  }

  /** Waits for a code by email: shows the boxes and the Resend timer. */
  function waitForCode(kind: VerifyKind) {
    setVerifyKind(kind);
    setSentTo(mail);
    setCode('');
    setSecondsLeft(RESEND_SECONDS);
    setStep('verify');
    setTimeout(() => codeInput.current?.focus(), 80);
  }

  /* ---------- actions ---------- */

  async function logIn() {
    if (!emailValid || !password || busy) return;
    setBusy(true);
    setError(null);
    const { error: e } = await supabase.auth.signInWithPassword({ email: mail, password });
    setBusy(false);
    if (e) {
      // Signed up but never confirmed: send the code again and ask for it.
      if ((e.message ?? '').toLowerCase().includes('email not confirmed')) {
        await supabase.auth.resend({ type: 'signup', email: mail });
        waitForCode('signup');
        return;
      }
      setError(passwordError(e));
      if ((e.message ?? '').toLowerCase().includes('invalid login credentials')) setWays(['code', 'reset']);
    }
    // Success: the app moves on by itself.
  }

  async function signUp() {
    if (!emailValid || !pwValid || busy) return;
    if (!web && !agreed) return nudge();
    setBusy(true);
    setError(null);
    const { data, error: e } = await supabase.auth.signUp({ email: mail, password });
    setBusy(false);
    if (e) return setError(passwordError(e));
    // An existing address comes back with no identities (Supabase hides that it exists).
    if (data.user && (data.user.identities?.length ?? 0) === 0) {
      setError('This email already has a Duoreels account. Log in instead: with your password, or with a code if you never set one.');
      setWays(['login', 'code']);
      return;
    }
    if (data.session) return; // no email check needed: signed in, on to setup.
    waitForCode('signup');
  }

  async function sendLoginCode() {
    if (!emailValid || busy) return;
    if (!web && !agreed) return nudge();
    setBusy(true);
    setError(null);
    const problem = await sendCode(mail);
    setBusy(false);
    if (problem) return setError(problem);
    waitForCode('email');
  }

  async function sendReset() {
    if (!emailValid || busy) return;
    setBusy(true);
    setError(null);
    const { error: e } = await supabase.auth.resetPasswordForEmail(mail);
    setBusy(false);
    if (e) return setError(friendlyAuthError(e));
    waitForCode('recovery');
  }

  async function resend() {
    if (busy || !sentTo) return;
    setBusy(true);
    const { error: e } =
      verifyKind === 'signup'
        ? await supabase.auth.resend({ type: 'signup', email: sentTo })
        : verifyKind === 'recovery'
          ? await supabase.auth.resetPasswordForEmail(sentTo)
          : await supabase.auth.signInWithOtp({ email: sentTo, options: { shouldCreateUser: true } });
    setBusy(false);
    if (e) return setError(friendlyAuthError(e));
    setSecondsLeft(RESEND_SECONDS);
    setInfo(`New code sent to ${sentTo}.`);
  }

  async function verify(value = code) {
    if (value.length !== CODE_LENGTH || busy || !sentTo) return;
    setBusy(true);
    setError(null);
    let problem: string | null = null;
    if (verifyKind === 'email') problem = await verifyCode(sentTo, value);
    else {
      const { error: e } = await supabase.auth.verifyOtp({ email: sentTo, token: value, type: verifyKind });
      problem = friendlyAuthError(e);
    }
    setBusy(false);
    if (problem) {
      setError(problem);
      setCode('');
      codeInput.current?.focus();
      return;
    }
    // Reset: signed in by the code, now choose the new password.
    if (verifyKind === 'recovery') {
      setPassword('');
      setStep('newpass');
    }
  }

  async function savePassword() {
    if (!pwValid || busy) return;
    setBusy(true);
    setError(null);
    const { error: e } = await supabase.auth.updateUser({ password });
    setBusy(false);
    if (e) return setError(passwordError(e));
    // Signed in already: the app moves on to Home.
  }

  function onCodeChange(digits: string) {
    setCode(digits);
    if (error) setError(null);
    if (digits.length === CODE_LENGTH) setTimeout(() => verify(digits), 300);
  }

  /* ---------- what's on screen ---------- */

  const title = {
    login: web ? 'Log in to Duoreels' : 'Welcome back',
    signup: 'Create your account',
    code: web ? 'Log in to Duoreels' : 'Welcome back',
    forgot: 'Reset your password',
    verify: verifyKind === 'recovery' ? 'Reset your password' : verifyKind === 'signup' ? 'Confirm your email' : 'Enter your code',
    newpass: 'Choose a new password',
  }[step];
  const sub = {
    login: 'Same account on the phone and the web.',
    signup: 'Creators and editors use the same app. Free to start.',
    code: 'Same account on the phone and the web.',
    forgot: 'We’ll email you a 6-digit code, then you choose a new password.',
    verify: `We sent a 6-digit code to ${sentTo ?? mail}.`,
    newpass: `At least ${MIN_PASSWORD} characters. You’ll use it to log in from now on.`,
  }[step];

  const emailField = (
    <>
      <FieldLabel>Email</FieldLabel>
      <TextField
        value={email}
        onChangeText={(t) => {
          setEmail(t);
          if (error) setError(null);
        }}
        placeholder="you@example.com"
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="email"
        keyboardType="email-address"
        textContentType={step === 'signup' ? 'username' : 'emailAddress'}
        returnKeyType="next"
        autoFocus={!email}
        accessibilityLabel="Email"
      />
    </>
  );

  const passwordField = (label: string, isNew: boolean, onSubmit: () => void) => (
    <>
      <View style={styles.labelRow}>
        <FieldLabel>{label}</FieldLabel>
      </View>
      <View>
        <TextField
          value={password}
          onChangeText={(t) => {
            setPassword(t);
            if (error) setError(null);
          }}
          placeholder={isNew ? `At least ${MIN_PASSWORD} characters` : 'Your password'}
          secureTextEntry={!show}
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete={isNew ? 'new-password' : 'current-password'}
          textContentType={isNew ? 'newPassword' : 'password'}
          returnKeyType="go"
          onSubmitEditing={onSubmit}
          accessibilityLabel={label}
          style={{ paddingRight: 52 }}
        />
        <Pressable accessibilityRole="button" accessibilityLabel={show ? 'Hide password' : 'Show password'} onPress={() => setShow((s) => !s)} hitSlop={8} style={styles.eye}>
          <Text style={styles.eyeText}>{show ? 'Hide' : 'Show'}</Text>
        </Pressable>
      </View>
      {isNew && password.length > 0 && (
        <View style={styles.hintRow}>
          <Icon name={pwValid ? 'check' : 'minus'} size={14} strokeWidth={2.2} color={pwValid ? Color.green : Color.meta} />
          <Text style={[styles.hint, pwValid && { color: Color.text2 }]}>At least {MIN_PASSWORD} characters</Text>
        </View>
      )}
    </>
  );

  let body: React.ReactNode = null;
  let primary: { label: string; onPress: () => void; disabled: boolean; needsAgree?: boolean } | null = null;
  let below: React.ReactNode = null;

  // Two clear ways to log in, side by side (like most apps): a password, or a code by email.
  const methods = (
    <View style={styles.methods}>
      <Chip label="Password" on={step === 'login'} onPress={() => go('login')} height={40} style={{ flex: 1 }} />
      <Chip label="Email code" on={step === 'code'} onPress={() => go('code')} height={40} style={{ flex: 1 }} />
    </View>
  );

  if (step === 'login') {
    body = (
      <>
        {methods}
        {emailField}
        {passwordField('Password', false, logIn)}
        <Pressable accessibilityRole="button" hitSlop={10} onPress={() => go('forgot')} style={styles.forgotWrap}>
          <Text style={styles.link}>Forgot password?</Text>
        </Pressable>
      </>
    );
    primary = { label: 'Log in', onPress: logIn, disabled: !emailValid || !password };
    below = (
      <Text style={styles.switchLine}>
        New to Duoreels?{' '}
        <Text style={styles.switchLink} onPress={() => go('signup')}>
          Create an account
        </Text>
      </Text>
    );
  } else if (step === 'signup') {
    body = (
      <>
        {emailField}
        {passwordField('Password', true, signUp)}
      </>
    );
    primary = { label: 'Create account', onPress: signUp, disabled: !emailValid || !pwValid, needsAgree: true };
    below = (
      <Text style={styles.switchLine}>
        Already have an account?{' '}
        <Text style={styles.switchLink} onPress={() => go('login')}>
          Log in
        </Text>
      </Text>
    );
  } else if (step === 'code') {
    body = (
      <>
        {methods}
        {emailField}
        <Text style={[styles.meta, { marginTop: 10 }]}>No password needed. New here? The code makes your account too.</Text>
      </>
    );
    primary = { label: 'Email me a code', onPress: sendLoginCode, disabled: !emailValid, needsAgree: true };
    below = (
      <Text style={styles.switchLine}>
        New to Duoreels?{' '}
        <Text style={styles.switchLink} onPress={() => go('signup')}>
          Create an account
        </Text>
      </Text>
    );
  } else if (step === 'forgot') {
    body = emailField;
    primary = { label: 'Send reset code', onPress: sendReset, disabled: !emailValid };
    below = (
      <Pressable accessibilityRole="button" onPress={() => go('login')} hitSlop={8} style={styles.altRow}>
        <Text style={styles.alt}>Back to log in</Text>
      </Pressable>
    );
  } else if (step === 'verify') {
    body = (
      <>
        <CodeBoxes ref={codeInput} value={code} onChange={onCodeChange} />
        <View style={styles.resendRow}>
          {secondsLeft > 0 ? (
            <Text style={styles.meta}>
              Resend in <Text style={styles.mono}>{mmss(secondsLeft)}</Text>
            </Text>
          ) : (
            <Pressable accessibilityRole="button" onPress={resend} hitSlop={12} disabled={busy}>
              <Text style={styles.link}>{busy ? 'Sending…' : 'Resend code'}</Text>
            </Pressable>
          )}
        </View>
        <Text style={[styles.meta, { marginTop: 10 }]}>Not there? Check spam, or the Promotions tab.</Text>
      </>
    );
    primary = { label: verifyKind === 'recovery' ? 'Continue' : 'Confirm', onPress: () => verify(), disabled: code.length !== CODE_LENGTH };
    below = (
      <Pressable accessibilityRole="button" onPress={() => go(verifyKind === 'signup' ? 'signup' : 'login')} hitSlop={8} style={styles.altRow}>
        <Text style={styles.alt}>Use a different email</Text>
      </Pressable>
    );
  } else {
    body = passwordField('New password', true, savePassword);
    primary = { label: 'Save password', onPress: savePassword, disabled: !pwValid };
  }

  const needsAgree = !web && !!primary?.needsAgree;
  const action = primary && (
    <MainButton
      label={primary.label}
      onPress={primary.onPress}
      disabled={primary.disabled || (needsAgree && !agreed)}
      loading={busy}
      onDisabledPress={needsAgree && !primary.disabled ? nudge : undefined}
    />
  );

  const back = step === 'login' ? undefined : () => go(step === 'newpass' ? 'login' : step === 'verify' ? (verifyKind === 'signup' ? 'signup' : 'login') : 'login');

  return (
    <View style={[styles.container, web && styles.webContainer]}>
      <StatusBar style="light" />
      <SafeAreaView style={styles.flex} edges={['top', 'bottom']}>
        <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          {web ? <View style={styles.webTop} /> : <TopBar onBack={back} />}
          <ScrollView style={styles.flex} contentContainerStyle={web ? [styles.pad, styles.webPad] : styles.pad} keyboardShouldPersistTaps="handled">
            <ScreenTitle>{title}</ScreenTitle>
            <Text style={styles.sub}>{sub}</Text>

            {web && (step === 'login' || step === 'signup' || step === 'code') && (providers.google || providers.apple) && (
              <>
                {providers.google && <Pressable accessibilityRole="button" onPress={() => oauth('google')} style={({ hovered }: { hovered?: boolean }) => [styles.oauth, hovered && styles.oauthHover]}>
                  <GoogleMark />
                  <Text style={styles.oauthText}>Continue with Google</Text>
                </Pressable>}
                {providers.apple && <Pressable accessibilityRole="button" onPress={() => oauth('apple')} style={({ hovered }: { hovered?: boolean }) => [styles.oauth, hovered && styles.oauthHover]}>
                  <AppleMark />
                  <Text style={styles.oauthText}>Continue with Apple</Text>
                </Pressable>}
                <View style={styles.orRow}>
                  <View style={styles.orLine} />
                  <Text style={styles.orText}>or with email</Text>
                  <View style={styles.orLine} />
                </View>
              </>
            )}

            {body}

            {info && !error && (
              <View style={styles.errorRow}>
                <Notice>{info}</Notice>
              </View>
            )}
            {error && (
              <View style={styles.errorRow}>
                <Notice tone="warn">{error}</Notice>
              </View>
            )}
            {ways.length > 0 && (
              <View style={styles.ways}>
                {ways.includes('login') && <Chip label="Log in" onPress={() => go('login')} height={36} />}
                {ways.includes('code') && <Chip label="Email me a code" onPress={() => { go('code'); setTimeout(sendLoginCode, 0); }} height={36} />}
                {ways.includes('reset') && <Chip label="Reset password" onPress={() => go('forgot')} height={36} />}
              </View>
            )}

            {web && (
              <View style={styles.webActions}>
                {action}
                {below}
                {primary?.needsAgree && (
                  <Text style={styles.webTerms}>
                    By continuing you agree to the{' '}
                    <Text style={styles.webLink} onPress={() => Linking.openURL('https://duoreels.app/terms')}>
                      Terms
                    </Text>{' '}
                    and{' '}
                    <Text style={styles.webLink} onPress={() => Linking.openURL('https://duoreels.app/privacy')}>
                      Privacy Policy
                    </Text>
                    .
                  </Text>
                )}
              </View>
            )}
          </ScrollView>

          {!web && (
            <View style={styles.footer}>
              {needsAgree && <AgreeRow ref={agreeRow} />}
              {action}
              {below}
            </View>
          )}
        </KeyboardAvoidingView>
      </SafeAreaView>
    </View>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: Color.black },
    flex: { flex: 1 },
    pad: { paddingHorizontal: Space.screenEdge, paddingBottom: Space.groups },
    sub: { ...Type.body, color: Color.text2, marginTop: 6, marginBottom: 18 },
    labelRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    eye: { position: 'absolute', right: 6, top: 0, bottom: 0, justifyContent: 'center', paddingHorizontal: 10 },
    eyeText: { fontFamily: Font.semibold, fontSize: 14, color: Color.text2 },
    hintRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 8 },
    hint: { fontFamily: Font.regular, fontSize: 13, lineHeight: 18, color: Color.meta },
    forgotWrap: { alignSelf: 'flex-end', marginTop: 12 },
    link: { ...Type.label, color: Color.violet },
    altRow: { alignSelf: 'center', paddingVertical: 6 },
    alt: { ...Type.label, color: Color.white },
    switchLine: { ...Type.label, fontFamily: Font.regular, color: Color.meta, textAlign: 'center', marginTop: 4 },
    switchLink: { fontFamily: Font.semibold, color: Color.violet },
    methods: { flexDirection: 'row', gap: 10, marginBottom: 18 },
    ways: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 12 },
    choiceRow: { marginTop: 14 },
    choice: { padding: 14, borderRadius: 12, backgroundColor: Color.surface },
    choicePressed: { backgroundColor: Color.control },
    choiceTitle: { fontFamily: Font.semibold, fontSize: 15, lineHeight: 20, color: Color.white },
    choiceSub: { fontFamily: Font.regular, fontSize: 13, lineHeight: 18, color: Color.meta, marginTop: 2 },
    resendRow: { marginTop: 12, minHeight: 20 },
    meta: { ...Type.label, fontFamily: Font.regular, color: Color.meta },
    mono: { ...Type.mono, color: Color.meta },
    errorRow: { marginTop: 16 },
    footer: { gap: Space.base, paddingHorizontal: Space.screenEdge, paddingTop: Space.base, paddingBottom: Space.screenEdge },
    webTop: { height: 8 },
    webPad: { paddingTop: 28 },
    webContainer: { backgroundColor: 'transparent' },
    webActions: { marginTop: 24, gap: 12 },
    webTerms: { ...Type.label, fontFamily: Font.regular, color: Color.meta, textAlign: 'center', marginTop: 2 },
    webLink: { color: Color.white, textDecorationLine: 'underline' },
    oauth: { height: 46, borderRadius: 12, backgroundColor: Color.control, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, marginBottom: 10 },
    oauthHover: { backgroundColor: Color.controlPressed },
    oauthText: { fontFamily: Font.semibold, fontSize: 15, color: Color.white },
    orRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 8, marginBottom: 4 },
    orLine: { flex: 1, height: 1, backgroundColor: '#2C2C30' },
    orText: { fontFamily: Font.regular, fontSize: 13, color: Color.meta },
  }),
);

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
