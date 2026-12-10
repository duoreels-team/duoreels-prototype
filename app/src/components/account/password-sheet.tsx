/** Me › Password: set one (joined with a code) or change it. Signed in already, so no old password. */
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { BigButton } from '@/components/brand/bits';
import { Icon } from '@/components/brand/icons';
import { TextField } from '@/components/brand/ui';
import { Color, Font } from '@/constants/brand';
import { supabase } from '@/lib/supabase';
import { friendlyAuthError } from '@/providers/auth-provider';

const MIN = 8;

export function PasswordSheet({ onDone }: { onDone: () => void }) {
  const [pw, setPw] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const ok = pw.length >= MIN;

  async function save() {
    if (!ok || busy) return;
    setBusy(true);
    setError(null);
    const { error: e } = await supabase.auth.updateUser({ password: pw });
    setBusy(false);
    if (e) return setError(friendlyAuthError(e));
    setSaved(true);
    setTimeout(onDone, 900);
  }

  return (
    <View>
      <Text style={styles.t20}>Password</Text>
      <Text style={styles.meta}>Log in with your email and this password, on the phone and the web. You can still use a code any time.</Text>
      <View style={{ marginTop: 14 }}>
        <TextField
          value={pw}
          onChangeText={(t) => {
            setPw(t);
            setError(null);
          }}
          placeholder={`At least ${MIN} characters`}
          secureTextEntry={!show}
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="new-password"
          textContentType="newPassword"
          returnKeyType="done"
          onSubmitEditing={save}
          autoFocus
          accessibilityLabel="New password"
          style={{ paddingRight: 52 }}
        />
        <Pressable accessibilityRole="button" accessibilityLabel={show ? 'Hide password' : 'Show password'} onPress={() => setShow((s) => !s)} hitSlop={8} style={styles.eye}>
          <Text style={styles.eyeText}>{show ? 'Hide' : 'Show'}</Text>
        </Pressable>
      </View>
      <View style={styles.hintRow}>
        <Icon name={ok ? 'check' : 'minus'} size={14} strokeWidth={2.2} color={ok ? Color.green : Color.meta} />
        <Text style={[styles.hint, ok && { color: Color.text2 }]}>At least {MIN} characters</Text>
      </View>
      {error && <Text style={styles.err}>{error}</Text>}
      <BigButton label={saved ? 'Saved' : 'Save password'} disabled={!ok || saved} loading={busy} onPress={save} style={{ marginTop: 16 }} />
      <View style={{ height: 12 }} />
    </View>
  );
}

const styles = StyleSheet.create({
  t20: { fontFamily: Font.bold, fontSize: 20, lineHeight: 24, color: Color.white, marginTop: 4, marginBottom: 6 },
  meta: { fontFamily: Font.regular, fontSize: 14, lineHeight: 20, color: Color.meta },
  eye: { position: 'absolute', right: 6, top: 0, bottom: 0, justifyContent: 'center', paddingHorizontal: 10 },
  eyeText: { fontFamily: Font.semibold, fontSize: 14, color: Color.text2 },
  hintRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 8 },
  hint: { fontFamily: Font.regular, fontSize: 13, lineHeight: 18, color: Color.meta },
  err: { fontFamily: Font.regular, fontSize: 13, lineHeight: 18, color: Color.danger, marginTop: 8 },
});
