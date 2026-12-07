/**
 * Chat with an editor (prototype V.thread): bubbles, send, the demo editor answers.
 * Real people (018, key = their account id): a real two-way chat, live, read on open.
 * Editor view (2edde01): the demo chat with a creator (ED_THREAD / ED_INBOX), kept on
 * this phone only, with the editor-side demo reply.
 */
import { useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View, type ScrollViewInstance } from 'react-native';
import Animated, { ZoomIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { InlineError, WaitingToSend } from '@/components/brand/error-state';
import { Icon } from '@/components/brand/icons';
import { PageTop } from '@/components/brand/top-bar';
import { Color, Font, themed } from '@/constants/brand';
import { edFullName } from '@/lib/ed-inbox';
import { ED_INBOX, ED_REPLY, ED_THREAD, setEd } from '@/lib/ed-state';
import { loadDm, markDmRead, onDm, sendDm, dmToMessage, type DmRow } from '@/lib/dms';
import { humanError, isNetworkError } from '@/lib/errors';
import { isOffline, onBackOnline } from '@/lib/net';
import { enqueue, newId, onQueueDone, retryQueued, useQueue, type DmItem } from '@/lib/offline-queue';
import { useAuth } from '@/providers/auth-provider';
import { useMarket } from '@/lib/market';
import { isRealKey, person } from '@/lib/people';
import { useIsDemo } from '@/lib/account';
import { editorFull, type Message } from '@/lib/review';
import { supabase } from '@/lib/supabase';
import { useOverlay } from '@/providers/overlay-provider';
import { useViewRole } from '@/providers/view-role';

const AUTO_REPLY = 'Sounds good! Send me the brief and I can start Friday.';
// Leo, Sara, Jon… aren't real people yet, so they answer with the prototype's demo reply.
const DEMO_EDITORS = ['L', 'S', 'J', 'F', 'K', 'D'];

/** Editor view, demo account only: the seeded chat (prototype msgs.M), else that person's inbox lines. */
function edSeed(k: string, demo: boolean): Message[] {
  if (!demo) return [];
  const seed = ED_THREAD[k] ?? ED_INBOX.filter((m) => m.by === k).map((m) => ({ me: false, t: m.t }));
  return seed.map((x, i) => ({ id: `ed-${k}-${i}`, editor_key: k, from_me: x.me, body: x.t, created_at: '' }));
}

export default function ThreadScreen() {
  const { k = 'L' } = useLocalSearchParams<{ k: string }>();
  const insets = useSafeAreaInsets();
  const { toast } = useOverlay();
  const editorView = useViewRole().role === 'editor';
  // Demo replies (Leo's "Sounds good!", the creator's answer) only on the demo account.
  const demo = useIsDemo();
  // A real person: the same chat in both views (creator and editor), stored in public.dms.
  const real = isRealKey(k);
  const [msgs, setMsgs] = useState<Message[]>(() => (editorView && !real ? edSeed(k, demo) : []));
  const [, setNameTick] = useState(0);
  const replyTime = useMarket().editors.find((e) => e.key === k)?.real?.replyTime;
  const [text, setText] = useState('');
  const [loadFailed, setLoadFailed] = useState(false);
  const scroll = useRef<ScrollViewInstance>(null);
  const uid = useAuth().session?.user.id;
  const retryLoad = useRef<() => void>(() => undefined);
  // Messages written offline: shown at once with "Waiting to send", sent when you're back.
  const queue = useQueue();
  const waiting = queue.filter((q): q is DmItem => q.kind === 'dm' && q.to === k && !msgs.some((m) => m.id === q.id));

  // The outbox sent one: it's a normal message now.
  useEffect(
    () =>
      onQueueDone((item, data) => {
        if (item.kind !== 'dm' || item.to !== k || !data) return;
        const row = data as DmRow;
        setMsgs((m) => (m.some((x) => x.id === row.id) ? m : [...m, dmToMessage({ ...row, from_me: true }, k)]));
      }),
    [k],
  );

  useEffect(() => {
    if (!real) return;
    let live = true;
    const load = () =>
      loadDm(k)
        .then((list) => {
          if (!live) return;
          setLoadFailed(false);
          if (!list) return;
          setMsgs(list);
          setNameTick((n) => n + 1);
          markDmRead(k);
        })
        .catch(() => live && setLoadFailed(true));
    load();
    retryLoad.current = load;
    const offNet = onBackOnline(load);
    // New messages arrive live; a message from them is read because you're looking at it.
    const off = onDm((row) => {
      if (row.sender_id !== k && row.recipient_id !== k) return;
      const mine = row.recipient_id === k;
      setMsgs((m) => (m.some((x) => x.id === row.id) ? m : [...m, dmToMessage({ ...row, from_me: mine }, k)]));
      if (!mine) markDmRead(k);
    });
    return () => {
      live = false;
      off();
      offNet();
    };
  }, [k, real]);

  useEffect(() => {
    if (real) return;
    if (editorView) {
      setEd((s) => ({ read: { ...s.read, [k]: true } }));
      return;
    }
    supabase
      .from('messages')
      .select('id, editor_key, from_me, body, created_at')
      .eq('editor_key', k)
      .order('created_at')
      .then(({ data }) => setMsgs((data as Message[]) ?? []));
  }, [k, editorView, real]);

  async function send() {
    const v = text.trim();
    if (!v) return;
    setText('');
    if (real) {
      // Its id is made here, so a retry can never send it twice.
      const id = newId();
      const queueIt = () => uid && enqueue({ kind: 'dm', id, uid, to: k, body: v, created_at: new Date().toISOString() });
      if (isOffline() && uid) {
        queueIt();
        return;
      }
      const { row, error } = await sendDm(k, v, id);
      if (error || !row) {
        if (uid && (isOffline() || isNetworkError(error))) {
          queueIt();
          return;
        }
        setText(v);
        toast(/yet/.test(error?.message ?? '') ? `${person(k).name} isn't taking messages right now` : humanError(error, 'Couldn’t send · try again'), undefined, false);
        return;
      }
      setMsgs((m) => (m.some((x) => x.id === row.id) ? m : [...m, dmToMessage({ ...row, from_me: true }, k)]));
      return;
    }
    if (editorView) {
      // Demo chat: stays on this phone; the creator answers with the prototype's line.
      setMsgs((m) => [...m, { id: `ed-me-${Date.now()}`, editor_key: k, from_me: true, body: v, created_at: '' }]);
      if (demo) setTimeout(() => setMsgs((m) => [...m, { id: `ed-re-${Date.now()}`, editor_key: k, from_me: false, body: ED_REPLY, created_at: '' }]), 1400);
      return;
    }
    const { data, error } = await supabase.from('messages').insert({ editor_key: k, from_me: true, body: v }).select('id, editor_key, from_me, body, created_at').single();
    if (error || !data) {
      setText(v);
      toast(humanError(error, 'Couldn’t send · try again'), undefined, false);
      return;
    }
    setMsgs((m) => [...m, data as Message]);
    if (!demo || !DEMO_EDITORS.includes(k)) return;
    setTimeout(async () => {
      const r = await supabase.from('messages').insert({ editor_key: k, from_me: false, body: AUTO_REPLY }).select('id, editor_key, from_me, body, created_at').single();
      if (r.data) setMsgs((m) => [...m, r.data as Message]);
    }, 1400);
  }

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <StatusBar style="light" />
      <PageTop title={real || !editorView ? editorFull(k) : edFullName(k)} sub={real ? replyTime || 'On Duoreels' : 'Usually replies in 1–2 h'} subAvatar={k} />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView ref={scroll} style={{ flex: 1 }} contentContainerStyle={styles.chat} onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: true })}>
          {real && loadFailed && !msgs.length && <InlineError text="Couldn’t load this chat" onRetry={() => retryLoad.current()} />}
          {real && !loadFailed && !msgs.length && !waiting.length && <Text style={styles.empty}>No messages yet · say hi to {person(k).name}</Text>}
          {msgs.map((m) => (
            <View key={m.id} style={{ gap: 2 }}>
              <Animated.View entering={ZoomIn.duration(350)} style={[styles.bubble, m.from_me ? styles.me : styles.them]}>
                <Text style={[styles.bubbleText, m.from_me && { color: Color.black }]}>{m.body}</Text>
              </Animated.View>
              {!m.from_me && !real && (editorView ? m.body === ED_REPLY && m.id.startsWith('ed-re-') : m.body === AUTO_REPLY) && <Text style={styles.demo}>Demo reply</Text>}
            </View>
          ))}
          {waiting.map((q) => (
            <View key={q.id} style={{ gap: 4 }}>
              <Animated.View entering={ZoomIn.duration(350)} style={[styles.bubble, styles.me, styles.queued]}>
                <Text style={[styles.bubbleText, { color: Color.black }]}>{q.body}</Text>
              </Animated.View>
              <WaitingToSend align="right" failed={q.failed} onRetry={() => retryQueued(q.id)} />
            </View>
          ))}
        </ScrollView>
        <View style={[styles.form, { paddingBottom: Math.max(12, insets.bottom) }]}>
          <TextInput
            value={text}
            onChangeText={setText}
            placeholder={`Message ${person(k).name}`}
            placeholderTextColor={Color.meta}
            selectionColor={Color.violet}
            keyboardAppearance="dark"
            returnKeyType="send"
            onSubmitEditing={send}
            style={styles.input}
          />
          <Pressable accessibilityRole="button" accessibilityLabel="Send" onPress={send} style={styles.send}>
            <Icon name="up" size={20} strokeWidth={2.4} color={Color.black} />
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  screen: { flex: 1, backgroundColor: Color.black },
  chat: { gap: 8, paddingVertical: 10, paddingHorizontal: 16 },
  bubble: { maxWidth: '78%', paddingVertical: 10, paddingHorizontal: 13, borderRadius: 16 },
  me: { alignSelf: 'flex-end', backgroundColor: Color.violet, borderBottomRightRadius: 5 },
  them: { alignSelf: 'flex-start', backgroundColor: Color.surface, borderBottomLeftRadius: 5 },
  queued: { opacity: 0.6 },
  empty: { fontFamily: Font.semibold, fontSize: 14, lineHeight: 20, color: Color.meta, textAlign: 'center', paddingVertical: 30 },
  demo: { fontFamily: Font.mono, fontSize: 13, lineHeight: 16, color: Color.meta, marginLeft: 4 },
  bubbleText: { fontFamily: Font.regular, fontSize: 15, lineHeight: 21, color: Color.white },
  form: { flexDirection: 'row', gap: 8, alignItems: 'center', paddingTop: 10, paddingHorizontal: 12 },
  input: { flex: 1, height: 48, borderRadius: 22, paddingHorizontal: 14, backgroundColor: Color.surface, fontFamily: Font.regular, fontSize: 15, color: Color.white },
  send: { width: 40, height: 40, borderRadius: 20, backgroundColor: Color.violet, alignItems: 'center', justifyContent: 'center' },
}));
