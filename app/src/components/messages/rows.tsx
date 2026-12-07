/**
 * Messages rows (prototype mrow / fold, 2c64f23): a chat row (44 pt avatar, name + last
 * name, "· project", last message, time, violet dot when unread) and a folder row
 * (48 pt Control square with an icon, title, sub, badge, chevron).
 */
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Avatar } from '@/components/brand/bits';
import { Icon, type IconName } from '@/components/brand/icons';
import { Color, Font, themed } from '@/constants/brand';
import type { Chat } from '@/lib/chats';
import { isRealKey, person } from '@/lib/people';
import { EDITOR_LAST, inboxTime } from '@/lib/review';

/** lastName / time: the editor view's demo inbox (ed-state ED_INBOX) gives its own surname and time. */
export function ChatRow({ chat: c, first, onPress, lastName, time }: { chat: Chat; first: boolean; onPress: () => void; lastName?: string; time?: string }) {
  const last = lastName ?? (isRealKey(c.k) ? person(c.k).last : EDITOR_LAST[c.k]);
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.mrow, !first && styles.line, pressed && styles.pressed]}>
      <Avatar k={c.k} size={44} />
      <View style={styles.tx}>
        <View style={styles.ml1}>
          <Text style={styles.name}>
            {person(c.k).name}
            {last ? ` ${last}` : ''}
          </Text>
          {c.project && (
            <Text style={styles.mproj} numberOfLines={1}>
              · {c.project}
            </Text>
          )}
        </View>
        <Text style={[styles.mtxt, c.unread && { color: '#EEEEEE' }]} numberOfLines={1}>
          {c.last.from_me ? `You: ${c.last.body}` : c.last.body}
        </Text>
      </View>
      <View style={styles.mr}>
        <Text style={styles.mtime}>{time ?? inboxTime(c.last.created_at)}</Text>
        <View style={[styles.dot, !c.unread && { opacity: 0 }]} />
      </View>
    </Pressable>
  );
}

export function FolderRow({ icon, title, sub, count, onPress, first = true }: { icon: IconName; title: string; sub: string; count?: number; onPress: () => void; first?: boolean }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.frow, !first && styles.line, pressed && styles.pressed]}>
      <View style={styles.fold}>
        <Icon name={icon} size={22} />
      </View>
      <View style={styles.tx}>
        <Text style={[styles.name, { fontSize: 16 }]}>{title}</Text>
        <Text style={styles.meta} numberOfLines={1}>
          {sub}
        </Text>
      </View>
      {!!count && (
        <View style={styles.badge}>
          <Text style={styles.badgeText}>{count}</Text>
        </View>
      )}
      <Icon name="chev" size={18} />
    </Pressable>
  );
}

const styles = themed(() => StyleSheet.create({
  mrow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 14 },
  frow: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 14 },
  line: { borderTopWidth: 1, borderTopColor: '#2A2A2E' },
  pressed: { backgroundColor: '#26262A' },
  tx: { flex: 1, minWidth: 0, gap: 3 },
  ml1: { flexDirection: 'row', alignItems: 'baseline', gap: 6, minWidth: 0 },
  name: { fontFamily: Font.semibold, fontSize: 16, lineHeight: 20, color: Color.white, flexShrink: 0 },
  mproj: { flex: 1, minWidth: 0, fontFamily: Font.regular, fontSize: 14, lineHeight: 18, color: Color.text2 },
  mtxt: { fontFamily: Font.regular, fontSize: 15, lineHeight: 20, color: Color.text2 },
  mr: { alignItems: 'flex-end', justifyContent: 'center', gap: 8, alignSelf: 'stretch' },
  mtime: { fontFamily: Font.regular, fontSize: 14, lineHeight: 18, color: Color.text2 },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: Color.violet },
  meta: { fontFamily: Font.regular, fontSize: 14, lineHeight: 20, color: Color.meta },
  fold: { width: 48, height: 48, borderRadius: 12, backgroundColor: Color.control, alignItems: 'center', justifyContent: 'center' },
  badge: { minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 5, backgroundColor: Color.violet, alignItems: 'center', justifyContent: 'center' },
  badgeText: { fontFamily: Font.bold, fontSize: 14, lineHeight: 18, color: Color.black },
}));
