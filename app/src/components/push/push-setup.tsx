/**
 * Part 5 · notifications, mounted once in the signed-in layout:
 *
 *  1. Asks at a sensible moment, never at launch: after your first project (creator view) or
 *     your first invite / joined project (editor view), our own sheet first ("Get a ping when
 *     Emily sends v2?"), then the system prompt. "Not now" waits 14 days.
 *  2. Saves this phone's push token on every start (dev build / TestFlight only) and your time
 *     zone (quiet hours on the server).
 *  3. A tap on a notification opens the right screen, in the right view (creator / editor),
 *     also when the tap started the app.
 *  4. Expo Go today: while the app is in the background, live events (new version, notes,
 *     invites, messages, payments) show as local notifications. Not when this phone has a
 *     real push token: the server sends those.
 */
import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { useEffect, useRef } from 'react';
import { AppState, StyleSheet, Text, View } from 'react-native';

import { BigButton } from '@/components/brand/bits';
import { Icon } from '@/components/brand/icons';
import { Color, Font } from '@/constants/brand';
import { onDm } from '@/lib/dms';
import { useLive } from '@/lib/live';
import { centsUsd } from '@/lib/payments';
import { isRealKey, person } from '@/lib/people';
import {
  askPermission,
  askSnoozed,
  hasRemoteToken,
  isWeb,
  notifyLocal,
  permissionState,
  registerPushToken,
  setUpNotificationHandler,
  snoozeAsk,
  type PushCategory,
  type PushData,
} from '@/lib/push';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/providers/auth-provider';
import { useOverlay } from '@/providers/overlay-provider';
import { useProjects } from '@/providers/projects-provider';
import { useViewRole } from '@/providers/view-role';

setUpNotificationHandler();

/** Only paths of our own screens (same rule as web "?open="). */
const SAFE = /^[a-z-]+(\/[A-Za-z0-9-]+)*$/;

export function PushSetup() {
  useTokenAndZone();
  useAskAtTheRightMoment();
  useOpenOnTap();
  useLocalWhileAway();
  return null;
}

/* ---------- 2. token + time zone ---------- */

function useTokenAndZone() {
  const { session, profile } = useAuth();
  const uid = session?.user.id;
  const tz = profile?.tz;
  const loaded = !!profile;
  useEffect(() => {
    if (!uid || !loaded || isWeb) return;
    registerPushToken();
    try {
      const here = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (here && here !== tz) supabase.from('profiles').update({ tz: here }).eq('id', uid).then(() => {});
    } catch {}
  }, [uid, loaded, tz]);
}

/* ---------- 1. the pre-prompt ---------- */

function useAskAtTheRightMoment() {
  const { session, profile } = useAuth();
  const { projects, status } = useProjects();
  const { role } = useViewRole();
  const { openSheet } = useOverlay();
  const asked = useRef(false);
  const me = session?.user.id;
  const off = profile?.notify_on === false;

  // Creator: a project of mine (not a draft). Editor: a project I joined, or an invite to me.
  const mine = projects.filter((p) => !p.is_draft && !p.is_sample && p.owner_id === me);
  const joined = projects.filter((p) => !p.is_draft && !p.is_sample && p.owner_id !== me);
  const firstMine = mine[0];
  const firstJoined = joined[0];
  const editorKey = firstMine?.editor_keys?.[0];
  const editorName = editorKey && isRealKey(editorKey) ? person(editorKey).name : null;
  const creatorName = firstJoined ? person(firstJoined.owner_id).name : null;
  const hasCreatorReason = !!firstMine;
  const hasJoined = !!firstJoined;

  useEffect(() => {
    if (!me || isWeb || off || status !== 'ready' || asked.current || askSnoozed()) return;
    let live = true;
    const t = setTimeout(async () => {
      let reason: 'creator' | 'editor' | null = null;
      if (role === 'creator' && hasCreatorReason) reason = 'creator';
      if (role === 'editor') {
        if (hasJoined) reason = 'editor';
        else {
          const { data } = await supabase.from('invites').select('id').eq('status', 'pending').eq('editor_key', me).limit(1);
          if (data?.length) reason = 'editor';
        }
      }
      if (!live || !reason || asked.current) return;
      if ((await permissionState()) !== 'undetermined') return;
      asked.current = true;
      const line = reason === 'creator' ? `Get a ping when ${editorName ?? 'your editor'} sends v2?` : `Get a ping when ${creatorName ?? 'your creator'} sends notes?`;
      openSheet(<AskSheet title={line} />);
    }, 1500);
    return () => {
      live = false;
      clearTimeout(t);
    };
    // The invites check also runs when one arrives live (below).
  }, [me, off, status, role, hasCreatorReason, hasJoined, editorName, creatorName, openSheet]);

  // A first invite arriving live (editor view) is a good moment too.
  useLive('invites', async () => {
    if (!me || isWeb || off || asked.current || askSnoozed() || role !== 'editor') return;
    const { data } = await supabase.from('invites').select('id').eq('status', 'pending').eq('editor_key', me).limit(1);
    if (!data?.length || asked.current || (await permissionState()) !== 'undetermined') return;
    asked.current = true;
    openSheet(<AskSheet title={`Get a ping when ${creatorName ?? 'a creator'} sends notes?`} />);
  });
}

function AskSheet({ title }: { title: string }) {
  const { closeSheet, toast } = useOverlay();
  return (
    <View>
      <View style={styles.bell}>
        <Icon name="bell" size={24} color={Color.violet} />
      </View>
      <Text style={styles.t20}>{title}</Text>
      <Text style={styles.meta}>New versions, notes, invites and messages. Change it any time in Me › Notifications.</Text>
      <View style={styles.buttons}>
        <BigButton
          label="Allow"
          onPress={async () => {
            closeSheet();
            const ok = await askPermission();
            if (ok) {
              await registerPushToken();
              toast("You're set · we'll ping you");
            } else {
              snoozeAsk();
            }
          }}
          style={styles.flex}
        />
        <BigButton
          label="Not now"
          tone="control"
          onPress={() => {
            snoozeAsk();
            closeSheet();
          }}
          style={styles.flex}
        />
      </View>
    </View>
  );
}

/* ---------- 3. tap → the right screen ---------- */

function useOpenOnTap() {
  const { role, roles, setRole } = useViewRole();
  const seen = useRef(new Set<string>());
  const view = useRef({ role, roles, setRole });
  useEffect(() => {
    view.current = { role, roles, setRole };
  });

  useEffect(() => {
    if (isWeb) return;
    const open = (res: Notifications.NotificationResponse | null) => {
      if (!res || res.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
      const id = res.notification.request.identifier;
      if (seen.current.has(id)) return;
      seen.current.add(id);
      Notifications.clearLastNotificationResponseAsync().catch(() => {});
      const data = (res.notification.request.content.data ?? {}) as PushData;
      const url = typeof data.url === 'string' ? data.url.replace(/^\/+/, '') : '';
      if (!url || !SAFE.test(url)) return;
      const v = view.current;
      const switching = !!data.as && data.as !== v.role && v.roles.includes(data.as);
      if (switching) v.setRole(data.as!);
      // Switching view redraws every screen: wait for it before opening.
      setTimeout(() => router.push(`/${url}` as never), switching ? 450 : 50);
    };
    // Cold start: the tap that opened the app.
    Notifications.getLastNotificationResponseAsync().then(open).catch(() => {});
    const sub = Notifications.addNotificationResponseReceivedListener(open);
    return () => sub.remove();
  }, []);
}

/* ---------- 4. local notifications while the app is in the background ---------- */

function useLocalWhileAway() {
  const { session, profile } = useAuth();
  const { projects } = useProjects();
  const me = session?.user.id;
  const ref = useRef({ profile, projects });
  useEffect(() => {
    ref.current = { profile, projects };
  });

  const away = () => !isWeb && AppState.currentState !== 'active' && !hasRemoteToken();
  const show = (n: { title: string; body: string; category: PushCategory; url?: string; as?: 'creator' | 'editor' | null }) => {
    if (away()) notifyLocal(ref.current.profile, n);
  };

  // "Emily uploaded v2", "Gaby sent 3 notes", "Emily asks for 1 more day"…
  useLive('news', (e) => {
    if (!away()) return;
    const p = e.projectId ? ref.current.projects.find((x) => x.id === e.projectId) : undefined;
    const creator = !!p && p.owner_id === me;
    const tag = (e.tag ?? '').toUpperCase();
    const category: PushCategory = e.action === 'ask' || /more day| kept /i.test(e.title) ? 'more_time' : tag.startsWith('NEW V') ? 'versions' : tag.includes('NOTE') ? 'notes' : 'versions';
    const tail = category === 'more_time' ? ' · tap to answer' : tag.startsWith('NEW V') ? ' · tap to review' : category === 'notes' ? ' · tap to see them' : '';
    show({
      title: p?.name ?? 'Duoreels',
      body: `${e.title}${tail}`,
      category,
      url: p ? (creator ? `project/${p.id}` : `ed-project/${p.id}`) : undefined,
      as: p ? (creator ? 'creator' : 'editor') : null,
    });
  });

  // An invite to me, or my editor said yes (projects-provider).
  useLive('alert', (e) => show({ title: e.title, body: e.body, category: e.category, url: e.url, as: e.as }));

  // A new message to me.
  useEffect(() => {
    if (!me || isWeb) return;
    return onDm((row) => {
      if (row.recipient_id !== me) return;
      const body = row.body.length > 120 ? `${row.body.slice(0, 117)}…` : row.body;
      show({ title: person(row.sender_id).name, body, category: 'messages', url: `thread/${row.sender_id}` });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me]);

  // Money held, sent or refunded (only changes while payments are switched on).
  useEffect(() => {
    if (!me || isWeb) return;
    const told = new Set<string>();
    const ch = supabase
      .channel(`push-payments-${me}-${Date.now()}`)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'payments' }, (e) => {
        const r = e.new as { id: string; status: string; user_id: string | null; editor_id: string | null; amount_cents: number; project_name: string };
        const key = `${r.id}:${r.status}`;
        if (told.has(key)) return;
        const amt = centsUsd(r.amount_cents);
        let n: { body: string; as: 'creator' | 'editor' } | null = null;
        if (r.status === 'paid' && r.editor_id === me) n = { body: `${amt} is held for you · paid out when it's approved`, as: 'editor' };
        else if (r.status === 'released' && r.editor_id === me) n = { body: `${amt} is on its way to you`, as: 'editor' };
        else if (r.status === 'refunded' && r.user_id === me) n = { body: `${amt} refunded to you`, as: 'creator' };
        if (!n) return;
        told.add(key);
        show({ title: r.project_name || 'Payment', body: n.body, category: 'payments', url: `payment/${r.id}`, as: n.as });
      })
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me]);
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  bell: { width: 48, height: 48, borderRadius: 24, backgroundColor: Color.control, alignItems: 'center', justifyContent: 'center', marginBottom: 12 },
  t20: { fontFamily: Font.bold, fontSize: 20, lineHeight: 24, color: Color.white, marginBottom: 8 },
  meta: { fontFamily: Font.regular, fontSize: 14, lineHeight: 20, color: Color.meta },
  buttons: { flexDirection: 'row', gap: 10, marginTop: 20 },
});
