/**
 * "Work on a computer" (prototype act.edWeb, 2edde01 / 5abbea3): the real web link for this
 * project (or the list), Copy, Open on computer, Email me the link.
 */
import * as Clipboard from 'expo-clipboard';
import * as WebBrowser from 'expo-web-browser';
import { Linking, StyleSheet, Text, View } from 'react-native';

import { BigButton } from '@/components/brand/bits';
import { CrownCircle, edStyles, LinkBox, SecButton } from '@/components/editor/ed-bits';
import { shortLink, webLink } from '@/lib/links';
import type { Project } from '@/lib/projects';
import { useAuth } from '@/providers/auth-provider';
import { useOverlay } from '@/providers/overlay-provider';

export function WebSheet({ project }: { project?: Pick<Project, 'id' | 'name'> | null }) {
  const { toast, closeSheet } = useOverlay();
  const { session } = useAuth();
  const link = webLink(project);
  const email = session?.user?.email ?? '';

  async function copy() {
    await Clipboard.setStringAsync(link);
    toast('Link copied');
  }

  async function open() {
    closeSheet();
    await WebBrowser.openBrowserAsync(link).catch(() => toast("Couldn't open the link", undefined, false));
  }

  async function mail() {
    const subject = `Duoreels · ${project?.name ?? 'My projects'} on a computer`;
    const url = `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(link)}`;
    closeSheet();
    try {
      await Linking.openURL(url);
    } catch {
      await Clipboard.setStringAsync(link);
      toast('No mail app · link copied instead', undefined, false);
    }
  }

  return (
    <View>
      <View style={styles.head}>
        <CrownCircle icon="laptop" />
        <Text style={edStyles.t20}>Work on a computer</Text>
      </View>
      <Text style={[edStyles.meta, { fontSize: 15, lineHeight: 21, marginBottom: 14 }]}>
        Bigger video, the brief beside it, keyboard shortcuts. Same account: notes, versions and uploads sync both ways.
      </Text>
      <LinkBox text={shortLink(link)} onCopy={copy} />
      <BigButton label="Open on computer" onPress={open} style={{ marginTop: 14 }} />
      <SecButton label="Email me the link" icon="mail" onPress={mail} style={{ marginTop: 10 }} />
      <Text style={[edStyles.meta, { textAlign: 'center', marginTop: 12 }]}>The web has Projects only. Marketplace, messages and payouts stay in the app.</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 4, marginBottom: 6 },
});
