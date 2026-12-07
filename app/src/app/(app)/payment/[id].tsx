/**
 * Receipt: one real payment (public.payments, 023) — project, the other person, amounts,
 * the service fee, dates and where the money is now.
 */
import { router, useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Avatar, Tag } from '@/components/brand/bits';
import { Icon } from '@/components/brand/icons';
import { PageTop } from '@/components/brand/top-bar';
import { Color, Font, Space } from '@/constants/brand';
import { AUTO_RELEASE_DAYS, centsUsd, DUOREELS_FEE_PCT, statusLabel, type PaymentRow } from '@/lib/payments';
import { myId, person } from '@/lib/people';
import { supabase } from '@/lib/supabase';

function fullDate(iso: string) {
  const d = new Date(iso);
  return `${d.toDateString().slice(4, 10)}, ${d.getFullYear()} · ${d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
}

export default function Receipt() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const [x, setX] = useState<PaymentRow | null | undefined>(undefined);

  useEffect(() => {
    let live = true;
    supabase
      .from('payments')
      .select('*')
      .eq('id', id)
      .maybeSingle()
      .then(({ data }) => live && setX((data as PaymentRow) ?? null));
    return () => {
      live = false;
    };
  }, [id]);

  if (x === undefined) {
    return (
      <View style={[styles.screen, { paddingTop: insets.top }]}>
        <PageTop title="Receipt" />
        <ActivityIndicator color={Color.violet} style={{ marginTop: 40 }} />
      </View>
    );
  }
  if (!x) {
    return (
      <View style={[styles.screen, { paddingTop: insets.top }]}>
        <PageTop title="Receipt" />
        <Text style={[styles.meta, { textAlign: 'center', marginTop: 40 }]}>This payment isn&apos;t here anymore.</Text>
      </View>
    );
  }

  const editorSide = x.editor_id === myId() && x.user_id !== myId();
  const other = editorSide ? x.user_id : x.editor_id;
  const otherName = other ? person(other).name : 'Deleted user';
  const total = x.amount_cents + x.fee_cents;
  const rows: [string, string, boolean?][] = [
    ['Project', x.project_name || 'Project'],
    [editorSide ? 'From' : 'Editor', otherName],
    ['Paid', x.paid_at ? fullDate(x.paid_at) : '—'],
    ...(x.released_at ? ([['Sent to the editor', fullDate(x.released_at)]] as [string, string][]) : []),
    ...(x.refunded_at ? ([['Refunded', fullDate(x.refunded_at)]] as [string, string][]) : []),
    ['Status', statusLabel(x, editorSide)],
    ['Price', centsUsd(x.amount_cents), true],
    ...(editorSide ? [] : ([[`Service fee ${DUOREELS_FEE_PCT}%`, centsUsd(x.fee_cents), true]] as [string, string, boolean][])),
  ];
  const tone = x.status === 'released' ? 'violet' : x.status === 'disputed' || (x.status === 'paid' && x.release_error) ? 'yellow' : 'grey';
  const tag = { pending: 'Not finished', paid: 'Held', released: editorSide ? 'Paid to you' : 'Sent', refunded: 'Refunded', disputed: 'Disputed', failed: 'Failed' }[x.status];

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <StatusBar style="light" />
      <PageTop title="Receipt" sub={x.project_name || undefined} />
      <ScrollView contentContainerStyle={[styles.pad, { paddingBottom: 40 + insets.bottom }]}>
        <View style={[styles.card, styles.hero]}>
          <Avatar k={other ?? 'X'} size={40} />
          <Text style={styles.big}>{centsUsd(editorSide ? x.amount_cents : total)}</Text>
          <Text style={styles.meta}>{editorSide ? `from ${otherName}` : `to ${otherName}`}</Text>
          <Tag label={tag} tone={tone} height={24} style={{ alignSelf: 'center', marginTop: 8 }} />
        </View>

        <View style={[styles.card, { marginTop: 14 }]}>
          {rows.map(([a, b, mono], i) => (
            <View key={a} style={[styles.row, i > 0 && styles.rowLine]}>
              <Text style={[styles.t15, styles.flex]}>{a}</Text>
              <Text style={mono ? styles.mono : styles.val} numberOfLines={1}>
                {b}
              </Text>
            </View>
          ))}
          {!editorSide && (
            <View style={[styles.row, styles.rowLine]}>
              <Text style={[styles.rowTitle, styles.flex]}>Total</Text>
              <Text style={styles.mono}>{centsUsd(total)}</Text>
            </View>
          )}
        </View>

        <Text style={[styles.meta, { marginTop: 14 }]}>
          {x.status === 'paid'
            ? x.release_error === 'editor_not_ready'
              ? editorSide
                ? 'Set up payouts in Payments and earnings to get it.'
                : `Waiting for ${otherName} to set up payouts. It goes to them as soon as they do.`
              : editorSide
                ? `Duoreels holds this until the final is approved, or ${AUTO_RELEASE_DAYS} days after your last version if there’s no reply.`
                : `Duoreels holds this until you approve the final, or ${AUTO_RELEASE_DAYS} days after the last version if you don’t reply.`
            : x.status === 'released'
              ? editorSide
                ? 'In your Stripe balance. It goes to your bank on your payout schedule.'
                : `Sent to ${otherName}.`
              : x.status === 'refunded'
                ? 'Refunded in full to the card it was paid with. Banks take 5–10 days to show it.'
                : x.status === 'disputed'
                  ? 'On hold while the dispute is checked. Nothing goes to the editor meanwhile.'
                  : 'This payment didn’t go through. Nothing was taken.'}
        </Text>

        {!!x.project_id && (
          <Pressable accessibilityRole="button" onPress={() => router.push(editorSide ? `/ed-project/${x.project_id}` : `/project/${x.project_id}`)} style={({ pressed }) => [styles.card, styles.row, { marginTop: 14 }, pressed && styles.rowPressed]}>
            <Icon name="projects" size={22} />
            <View style={styles.flex}>
              <Text style={styles.rowTitle}>Open {x.project_name || 'the project'}</Text>
            </View>
            <Icon name="chev" size={18} />
          </Pressable>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Color.black },
  pad: { paddingHorizontal: Space.screenEdge },
  flex: { flex: 1, minWidth: 0 },
  card: { borderRadius: 12, backgroundColor: Color.surface, overflow: 'hidden' },
  hero: { alignItems: 'center', paddingVertical: 20, paddingHorizontal: 16, marginTop: 4, gap: 2 },
  big: { fontFamily: Font.display, fontSize: 44, lineHeight: 48, paddingTop: 4, color: Color.white, marginTop: 8 },
  meta: { fontFamily: Font.regular, fontSize: 14, lineHeight: 20, color: Color.meta },
  t15: { fontFamily: Font.regular, fontSize: 15, lineHeight: 20, color: Color.text2 },
  val: { fontFamily: Font.semibold, fontSize: 14, lineHeight: 20, color: Color.white, maxWidth: '60%' },
  mono: { fontFamily: Font.mono, fontSize: 14, lineHeight: 20, color: Color.white },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 },
  rowLine: { borderTopWidth: 1, borderTopColor: '#2A2A2E' },
  rowPressed: { backgroundColor: '#26262A' },
  rowTitle: { fontFamily: Font.semibold, fontSize: 15, lineHeight: 20, color: Color.white },
});
