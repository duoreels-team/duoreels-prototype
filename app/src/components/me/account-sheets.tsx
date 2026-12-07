/**
 * Me → "Delete account" (Apple 5.1.1(v)): three sheets in one —
 *   1. what goes and what stays · Continue / Keep my account
 *   2. a 6-digit code to your email (same boxes as sign-in)
 *   3. the red "Delete my account" → Edge Function delete-account, then Welcome.
 * The demo account gets one line instead: it can't be deleted (the server refuses too).
 * Red (Color.danger) is only for this flow's row and final button.
 */
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { BigButton } from '@/components/brand/bits';
import { Icon } from '@/components/brand/icons';
import { CODE_LENGTH, CodeBoxes, type CodeBoxesHandle } from '@/components/brand/code-boxes';
import { Notice } from '@/components/brand/ui';
import { Color, Font, Type, themed } from '@/constants/brand';
import { checkDeleteCode, deleteMyAccount, DEMO_CANT_DELETE, downloadMyData, sendDeleteCode, wipeThisPhone } from '@/lib/account-data';
import { useAuth } from '@/providers/auth-provider';
import { useOverlay } from '@/providers/overlay-provider';

const RESEND_SECONDS = 60;
const mmss = (t: number) => `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;

const GOES = [
  'Your projects, with their versions, notes and files',
  'Messages you sent',
  'Your editor page',
  'Notifications on your phones',
  'Your plan and payout account · money held for your projects is refunded',
];

export function DeleteAccountSheet() {
  const { session, profile } = useAuth();
  const { closeSheet } = useOverlay();
  const [step, setStep] = useState<'what' | 'code' | 'final'>('what');
  const email = session?.user.email ?? '';

  if (profile?.is_demo) {
    return (
      <View>
        <Text style={styles.t20}>Delete account</Text>
        <Text style={styles.body}>{DEMO_CANT_DELETE} The team shares it for showing Duoreels.</Text>
        <View style={styles.one}>
          <BigButton label="OK" tone="control" onPress={closeSheet} />
        </View>
      </View>
    );
  }

  if (step === 'code') return <CodeStep email={email} onDone={() => setStep('final')} />;
  if (step === 'final') return <FinalStep />;

  return (
    <View>
      <Text style={styles.t20}>Delete your account?</Text>
      <Text style={styles.label}>What goes</Text>
      {GOES.map((line) => (
        <Text key={line} style={styles.bullet}>
          · {line}
        </Text>
      ))}
      <Text style={styles.label}>What stays</Text>
      <Text style={styles.body}>On other people&apos;s projects, the work you delivered stays. You show there as &quot;Deleted user&quot;.</Text>
      <Text style={[styles.body, styles.strong, { marginTop: 12 }]}>This can&apos;t be undone.</Text>
      <View style={styles.pair}>
        <BigButton label="Keep my account" tone="control" onPress={closeSheet} style={styles.flex} />
        <BigButton label="Continue" onPress={() => setStep('code')} disabled={!email} style={styles.flex} />
      </View>
    </View>
  );
}

/**
 * The last group on Me (creator and editor view): Privacy Policy and Terms of Service (Part 4),
 * "Download my data" and the red "Delete account" row.
 */
export function AccountRows({ style }: { style?: StyleProp<ViewStyle> }) {
  const { openSheet, toast } = useOverlay();
  const [exporting, setExporting] = useState(false);

  async function download() {
    if (exporting) return;
    setExporting(true);
    const problem = await downloadMyData();
    setExporting(false);
    if (problem) toast(problem, undefined, false);
  }

  return (
    <View style={[styles.list, style]}>
      <Pressable accessibilityRole="button" onPress={() => router.push('/legal/privacy')} style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}>
        <Text style={[styles.rowTitle, styles.flex]}>Privacy Policy</Text>
        <Icon name="chev" size={18} />
      </Pressable>
      <Pressable accessibilityRole="button" onPress={() => router.push('/legal/terms')} style={({ pressed }) => [styles.row, styles.rowLine, pressed && styles.rowPressed]}>
        <Text style={[styles.rowTitle, styles.flex]}>Terms of Service</Text>
        <Icon name="chev" size={18} />
      </Pressable>
      <Pressable accessibilityRole="button" disabled={exporting} onPress={download} style={({ pressed }) => [styles.row, styles.rowLine, pressed && styles.rowPressed]}>
        <View style={styles.flex}>
          <Text style={styles.rowTitle}>Download my data</Text>
          <Text style={styles.meta}>{exporting ? 'Getting your data…' : 'A file with everything Duoreels keeps'}</Text>
        </View>
        {exporting ? <ActivityIndicator color={Color.meta} /> : <Icon name="chev" size={18} />}
      </Pressable>
      <Pressable accessibilityRole="button" onPress={() => openSheet(<DeleteAccountSheet />)} style={({ pressed }) => [styles.row, styles.rowLine, pressed && styles.rowPressed]}>
        <Text style={[styles.rowTitle, styles.flex, { color: Color.danger }]}>Delete account</Text>
      </Pressable>
    </View>
  );
}

/* ---------- 2. the email code ---------- */

function CodeStep({ email, onDone }: { email: string; onDone: () => void }) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState<'send' | 'verify' | null>('send');
  const [error, setError] = useState<string | null>(null);
  const [left, setLeft] = useState(0);
  const boxes = useRef<CodeBoxesHandle>(null);
  const sent = useRef(false);

  async function send() {
    setBusy('send');
    setError(null);
    const problem = await sendDeleteCode(email);
    setBusy(null);
    if (problem) {
      setError(problem);
      return;
    }
    setCode('');
    setLeft(RESEND_SECONDS);
    setTimeout(() => boxes.current?.focus(), 50);
  }

  // Send the first code as soon as this step opens.
  useEffect(() => {
    if (sent.current) return;
    sent.current = true;
    send();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (left <= 0) return;
    const t = setTimeout(() => setLeft((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [left]);

  async function verify(value = code) {
    if (value.length !== CODE_LENGTH || busy) return;
    setBusy('verify');
    setError(null);
    const problem = await checkDeleteCode(email, value);
    setBusy(null);
    if (problem) {
      setError(problem);
      setCode('');
      boxes.current?.focus();
      return;
    }
    onDone();
  }

  return (
    <View>
      <Text style={styles.t20}>Check it&apos;s you</Text>
      <Text style={[styles.body, { marginBottom: 12 }]}>
        {busy === 'send' && !left ? `Sending a 6-digit code to ${email}…` : `We sent a 6-digit code to ${email}.`}
      </Text>
      <CodeBoxes
        ref={boxes}
        inSheet
        value={code}
        onChange={(digits) => {
          setCode(digits);
          if (error) setError(null);
          if (digits.length === CODE_LENGTH) setTimeout(() => verify(digits), 350);
        }}
      />
      <View style={styles.resendRow}>
        {left > 0 ? (
          <Text style={styles.meta}>
            Resend in <Text style={styles.mono}>{mmss(left)}</Text>
          </Text>
        ) : busy === 'send' ? null : (
          <Pressable accessibilityRole="button" onPress={send} hitSlop={12} disabled={busy !== null}>
            <Text style={styles.resend}>Resend code</Text>
          </Pressable>
        )}
      </View>
      {error && (
        <View style={{ marginTop: 12 }}>
          <Notice tone="warn">{error}</Notice>
        </View>
      )}
      <View style={styles.one}>
        <BigButton label="Check code" onPress={() => verify()} disabled={code.length !== CODE_LENGTH} loading={busy === 'verify'} />
      </View>
    </View>
  );
}

/* ---------- 3. the red button ---------- */

function FinalStep() {
  const { closeSheet } = useOverlay();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [demo, setDemo] = useState(false);

  async function remove() {
    if (busy) return;
    setBusy(true);
    setError(null);
    const problem = await deleteMyAccount();
    if (problem) {
      setBusy(false);
      setError(problem);
      if (problem === DEMO_CANT_DELETE) setDemo(true);
      return;
    }
    // Gone on the server: sign out here and forget this phone's copy, then Welcome
    // (it says "Your account is deleted").
    await wipeThisPhone();
    setTimeout(() => {
      try {
        router.replace('/welcome');
      } catch {
        /* signing out already took you there */
      }
    }, 50);
  }

  return (
    <View>
      <Text style={styles.t20}>Last step</Text>
      <Text style={styles.body}>Your account and everything listed before is deleted now. This can&apos;t be undone.</Text>
      {error && (
        <View style={{ marginTop: 12 }}>
          <Notice tone="warn">{error}</Notice>
        </View>
      )}
      <View style={styles.stack}>
        {!demo && <DangerButton label={error ? 'Try again' : 'Delete my account'} loading={busy} onPress={remove} />}
        <BigButton label="Keep my account" tone="control" onPress={closeSheet} disabled={busy} />
      </View>
    </View>
  );
}

/** The one red button (Color.danger): same size and type as every other button. */
function DangerButton({ label, onPress, loading }: { label: string; onPress: () => void; loading?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ busy: !!loading }}
      disabled={loading}
      onPress={onPress}
      style={({ pressed }) => [styles.danger, pressed && { opacity: 0.85, transform: [{ translateY: 1 }] }]}>
      {loading ? <ActivityIndicator color={Color.black} /> : <Text style={styles.dangerText}>{label.toUpperCase()}</Text>}
    </Pressable>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    flex: { flex: 1, minWidth: 0 },
    list: { borderRadius: 12, backgroundColor: Color.surface, overflow: 'hidden' },
    row: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, minHeight: 52 },
    rowLine: { borderTopWidth: 1, borderTopColor: '#2A2A2E' },
    rowPressed: { backgroundColor: '#26262A' },
    rowTitle: { fontFamily: Font.semibold, fontSize: 15, lineHeight: 20, color: Color.white },
    t20: { fontFamily: Font.bold, fontSize: 20, lineHeight: 24, color: Color.white, marginTop: 6, marginBottom: 8 },
    body: { fontFamily: Font.regular, fontSize: 15, lineHeight: 22, color: Color.text2 },
    strong: { fontFamily: Font.semibold, color: Color.white },
    label: { ...Type.mono, color: Color.meta, textTransform: 'uppercase', letterSpacing: 1, marginTop: 14, marginBottom: 6 },
    bullet: { fontFamily: Font.regular, fontSize: 15, lineHeight: 22, color: Color.text2 },
    meta: { fontFamily: Font.regular, fontSize: 14, lineHeight: 20, color: Color.meta },
    mono: { ...Type.mono, color: Color.meta },
    resend: { ...Type.label, color: Color.violet },
    resendRow: { marginTop: 12, minHeight: 20 },
    pair: { flexDirection: 'row', gap: 10, marginTop: 20 },
    one: { marginTop: 20 },
    stack: { gap: 10, marginTop: 20 },
    danger: { height: 48, borderRadius: 12, paddingHorizontal: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: Color.danger },
    dangerText: { fontFamily: Font.display, fontSize: 20, lineHeight: 25, paddingTop: 2, letterSpacing: 0.6, color: Color.black },
  }),
);
