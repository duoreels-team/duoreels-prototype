/**
 * Sheets used by New project: "Who edits?" (pickEditor) and "Invite sent" (inviteSheet).
 */
import * as Clipboard from 'expo-clipboard';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { Avatar, BigButton, IconButton } from '@/components/brand/bits';
import { Icon, type IconName } from '@/components/brand/icons';
import { Color, Font } from '@/constants/brand';
import { useIsDemo } from '@/lib/account';
import { useMarket } from '@/lib/market';
import { myId } from '@/lib/people';
import { editorFull, usd } from '@/lib/review';

const EDITORS: [string, string, string][] = [
  ['L', 'Leo Park', 'Worked together 4 times'],
  ['S', 'Sara Kim', 'From Marketplace · $75'],
];

/** Not picked yet: New project starts here, so nobody is ever your editor by default (020). */
export const NO_PICK = '';
/** "Invite by email or @username": what was typed, kept until Create. */
export const TYPED = 'invite:';
export const typedWho = (k: string) => (k.startsWith(TYPED) ? k.slice(TYPED.length) : null);

/** An email or an @username (what invite_editor accepts). */
export function validWho(text: string) {
  const t = text.trim();
  return /^@[A-Za-z0-9_.]{2,}$/.test(t) || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(t);
}

export function editorFullName(k: string) {
  if (k === NO_PICK) return 'Choose an editor';
  if (k === 'E') return 'Decide later';
  return typedWho(k) ?? editorFull(k);
}

/**
 * "Who edits?" (020): someone you worked with or saved, a real editor from the Marketplace,
 * someone you invite by email or @username, or Decide later. Never yourself.
 */
export function PickEditorSheet({
  selected,
  past = [],
  onPick,
  onShareLink,
  onMarketplace,
  laterLabel = 'Decide later',
}: {
  selected: string;
  /** Real editors you've had on other projects (their account ids). */
  past?: string[];
  onPick: (k: string) => void;
  onShareLink?: () => void;
  onMarketplace: () => void;
  laterLabel?: string;
}) {
  const demo = useIsDemo();
  const market = useMarket();
  const [typing, setTyping] = useState(() => typedWho(selected) !== null);
  const [who, setWho] = useState(() => typedWho(selected) ?? '');
  const [tried, setTried] = useState(false);
  // Real accounts: editors you worked with, then the real ones you saved (never yourself).
  const me = myId();
  const savedRows = market.editors.filter((e) => e.real && market.saved.includes(e.key) && e.key !== me && !past.includes(e.key));
  const rows: [string, string, string][] = demo
    ? EDITORS
    : [
        ...past.filter((k) => k !== me).map((k): [string, string, string] => [k, editorFull(k), 'Worked together']),
        ...savedRows.map((e): [string, string, string] => [e.key, e.name, `Saved · from ${usd(e.price)}`]),
      ];

  if (typing) {
    const ok = validWho(who);
    return (
      <View>
        <Text style={styles.t20}>Invite by email or @username</Text>
        <TextInput
          autoFocus
          value={who}
          onChangeText={setWho}
          placeholder="name@email.com or @username"
          placeholderTextColor={Color.meta}
          selectionColor={Color.violet}
          keyboardAppearance="dark"
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="done"
          onSubmitEditing={() => (ok ? onPick(TYPED + who.trim()) : setTried(true))}
          style={styles.input}
        />
        <Text style={styles.hint}>{tried && !ok ? 'Type an email (name@email.com) or an @username.' : 'They get an invite. If they’re new, they join when they sign up.'}</Text>
        <View style={{ marginTop: 16 }}>
          <BigButton label="Use this" onPress={() => (ok ? onPick(TYPED + who.trim()) : setTried(true))} />
        </View>
        <Pressable accessibilityRole="button" onPress={() => setTyping(false)} style={styles.backLink}>
          <Text style={styles.meta}>Back</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View>
      <Text style={styles.t20}>Who edits?</Text>
      <View style={styles.list}>
        {rows.map(([k, n, m], i) => (
          <Row key={k} first={i === 0} onPress={() => onPick(k)} lead={<Avatar k={k} size={34} />} title={n} sub={m} trail={selected === k ? <Icon name="check" size={18} /> : null} />
        ))}
        {demo && onShareLink && <Row onPress={onShareLink} icon="link" title="Share a link instead" sub="Anyone you send it to can join" />}
        <Row first={rows.length === 0} onPress={onMarketplace} icon="bag" title="Find one in Marketplace" trail={<Icon name="chev" size={18} />} />
        <Row onPress={() => setTyping(true)} icon="mail" title="Invite by email or @username" trail={typedWho(selected) !== null ? <Icon name="check" size={18} /> : <Icon name="chev" size={18} />} />
        <Row onPress={() => onPick('E')} icon="clock" title={laterLabel} sub="Start now, invite an editor any time" trail={selected === 'E' ? <Icon name="check" size={18} /> : null} />
      </View>
    </View>
  );
}

export function InviteSheet({
  editorName,
  projectName,
  code,
  onDone,
  onCopied,
}: {
  editorName: string;
  projectName: string;
  code: string;
  onDone: () => void;
  onCopied: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const slug = (projectName || 'reel').toLowerCase().replace(/[^a-z]+/g, '-').slice(0, 14);
  const link = `duoreels.app/j/${slug}-${code}`;
  return (
    <View>
      <Text style={styles.ptitle}>INVITE SENT TO {editorName.toUpperCase()}</Text>
      <Text style={styles.t15}>{editorName} can start as soon as he opens the link. Anyone else you share it with joins too.</Text>
      <View style={styles.linkRow}>
        <Icon name="link" size={18} />
        <Text style={styles.linkText} numberOfLines={1}>
          {link}
        </Text>
        <IconButton
          name={copied ? 'check' : 'copy'}
          label="Copy"
          size={18}
          width={34}
          style={{ height: 34 }}
          onPress={async () => {
            await Clipboard.setStringAsync(`https://${link}`);
            setCopied(true);
            onCopied();
          }}
        />
      </View>
      <View style={{ marginTop: 22 }}>
        <BigButton label="Done" onPress={onDone} />
      </View>
    </View>
  );
}

function Row({
  first,
  onPress,
  icon,
  lead,
  title,
  sub,
  trail,
}: {
  first?: boolean;
  onPress: () => void;
  icon?: IconName;
  lead?: React.ReactNode;
  title: string;
  sub?: string;
  trail?: React.ReactNode;
}) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.row, !first && styles.rowLine, pressed && styles.rowPressed]}>
      {lead ?? (icon && <Icon name={icon} size={22} />)}
      <View style={styles.tx}>
        <Text style={styles.rowTitle}>{title}</Text>
        {sub && <Text style={styles.meta}>{sub}</Text>}
      </View>
      {trail}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  t20: {
    fontFamily: Font.bold,
    fontSize: 20,
    lineHeight: 24,
    color: Color.white,
    marginTop: 4,
    marginBottom: 12,
  },
  ptitle: {
    fontFamily: Font.display,
    fontSize: 40,
    lineHeight: 42,
    paddingTop: 4,
    letterSpacing: 0.2,
    color: Color.white,
    marginTop: 6,
    marginBottom: 10,
  },
  t15: {
    fontFamily: Font.regular,
    fontSize: 15,
    lineHeight: 22,
    color: Color.text2,
    marginBottom: 16,
  },
  hint: {
    fontFamily: Font.regular,
    fontSize: 14,
    lineHeight: 20,
    color: Color.meta,
    marginTop: -4,
    marginBottom: 12,
  },
  list: {
    backgroundColor: Color.surface,
    borderRadius: 12,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
  },
  rowLine: {
    borderTopWidth: 1,
    borderTopColor: '#2A2A2E',
  },
  rowPressed: {
    backgroundColor: '#26262A',
  },
  tx: {
    flex: 1,
    minWidth: 0,
  },
  rowTitle: {
    fontFamily: Font.semibold,
    fontSize: 15,
    lineHeight: 20,
    color: Color.white,
  },
  meta: {
    fontFamily: Font.regular,
    fontSize: 14,
    lineHeight: 20,
    color: Color.meta,
    marginTop: 2,
  },
  linkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: 12,
    backgroundColor: Color.black,
  },
  linkText: {
    flex: 1,
    minWidth: 0,
    fontFamily: Font.mono,
    fontSize: 14,
    lineHeight: 20,
    color: Color.white,
  },
  input: {
    height: 52,
    borderRadius: 12,
    paddingHorizontal: 16,
    backgroundColor: Color.control,
    fontFamily: Font.regular,
    fontSize: 15,
    color: Color.white,
    marginBottom: 12,
  },
  backLink: {
    alignSelf: 'center',
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 16,
    marginTop: 4,
  },
});
