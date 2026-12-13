/**
 * "Work on a computer": this sheet is on the phone, so it never opens the web here.
 * It gets the editor to their computer the way mature apps do:
 *   1. a short address to type (duoreels.app/app),
 *   2. "Email me the link": a real sign-in email to their own address that brings them to
 *      this project with their email filled in; one code, once per browser (the web
 *      remembers the sign-in after that),
 *   3. Copy link (AirDrop / Messages to the Mac).
 */
import * as Clipboard from 'expo-clipboard';
import { useState } from 'react';
import { Share, StyleSheet, Text, View } from 'react-native';

import { BigButton } from '@/components/brand/bits';
import { CrownCircle, edStyles, SecButton } from '@/components/editor/ed-bits';
import { Color, Font } from '@/constants/brand';
import { webLink } from '@/lib/links';
import type { Project } from '@/lib/projects';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/providers/auth-provider';
import { useOverlay } from '@/providers/overlay-provider';

export function WebSheet({ project }: { project?: Pick<Project, 'id' | 'name'> | null }) {
  const { toast, closeSheet } = useOverlay();
  const { session } = useAuth();
  const email = session?.user?.email ?? '';
  const link = webLink(project, email);
  const [sending, setSending] = useState(false);

  async function copy() {
    await Clipboard.setStringAsync(link);
    toast('Link copied · paste it on your computer');
  }

  async function mail() {
    if (!email) return copy();
    setSending(true);
    // Supabase sends the sign-in email (the code, plus a one-click link if the email template
    // has {{ .ConfirmationURL }}); the link brings them back to this project on the web.
    const { error } = await supabase.auth.signInWithOtp({ email, options: { shouldCreateUser: false, emailRedirectTo: link } });
    setSending(false);
    if (error) {
      await Share.share({ message: link }).catch(() => {});
      return;
    }
    closeSheet();
    toast(`Sent to ${email} · open it on your computer`);
  }

  return (
    <View>
      <View style={styles.head}>
        <CrownCircle icon="laptop" />
        <Text style={edStyles.t20}>Work on a computer</Text>
      </View>
      <Text style={[edStyles.meta, { fontSize: 15, lineHeight: 21, marginBottom: 16 }]}>
        Bigger video, the brief beside it. Same account: notes, versions and uploads sync both ways.
      </Text>

      <Text style={styles.label}>ON YOUR COMPUTER, GO TO</Text>
      <View style={styles.addr}>
        <Text style={styles.addrText}>duoreels.app/app</Text>
      </View>

      <BigButton label={sending ? 'Sending…' : 'Email me the link'} onPress={mail} style={{ marginTop: 16 }} />
      <SecButton label="Copy link" icon="copy" onPress={copy} style={{ marginTop: 10 }} />
      <Text style={[edStyles.meta, { textAlign: 'center', marginTop: 12 }]}>
        {email ? `We'll send it to ${email}. ` : ''}You sign in once per computer; it remembers you after that.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 4, marginBottom: 6 },
  label: { fontFamily: Font.mono, fontSize: 12, letterSpacing: 1.4, color: Color.meta, marginBottom: 8 },
  addr: { height: 56, borderRadius: 14, backgroundColor: Color.control, alignItems: 'center', justifyContent: 'center' },
  addrText: { fontFamily: Font.semibold, fontSize: 22, color: Color.white, letterSpacing: 0.3 },
});

/** On the web: the way back to the phone (the laptop button becomes a phone button there). */
export function PhoneSheet() {
  const { closeSheet } = useOverlay();
  const { session } = useAuth();
  const email = session?.user.email;
  return (
    <View>
      <Text style={[edStyles.t20, { marginTop: 4, marginBottom: 6 }]}>Open on your iPhone</Text>
      <Text style={[edStyles.meta, { fontSize: 15, lineHeight: 21, marginBottom: 16 }]}>
        Same account in the Duoreels app{email ? ` (${email})` : ''}: notes, versions and uploads are already there. Messages, Marketplace and Me live in the app.
      </Text>
      <BigButton
        label="Get the iPhone app"
        onPress={() => {
          closeSheet();
          if (typeof window !== 'undefined') window.open('https://duoreels.app/#download', '_blank');
        }}
      />
      <View style={{ height: 12 }} />
    </View>
  );
}
