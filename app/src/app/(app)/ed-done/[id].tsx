/**
 * Editor view · Done (prototype V['ed-done'], 2edde01): the final cut, what you were paid,
 * who owns the video, and "Ask <creator> to show it in my reels".
 */
import { useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { IconButton } from '@/components/brand/bits';
import { Icon } from '@/components/brand/icons';
import { PageTop } from '@/components/brand/top-bar';
import { edStyles, SecButton } from '@/components/editor/ed-bits';
import { EdMoreSheet, EdVideo, useAskShowReel, useCreatorName, useEdP } from '@/components/editor/ed-sheets';
import { Color, Space } from '@/constants/brand';
import { useEd } from '@/lib/ed-state';
import { useIsDemo } from '@/lib/account';
import { centsUsd, statusLabel, useProjectPayment } from '@/lib/payments';
import { money, usd } from '@/lib/review';
import { useOverlay } from '@/providers/overlay-provider';

export default function EdDone() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const p = useEdP(id);
  const me = useCreatorName(id);
  const isDemo = useIsDemo();
  const { payment } = useProjectPayment(id);
  const ed = useEd();
  const askShow = useAskShowReel(id);
  const { openSheet } = useOverlay();

  if (!p) {
    return (
      <View style={[styles.screen, { paddingTop: insets.top }]}>
        <PageTop title="" />
      </View>
    );
  }

  const m = money(p.project);
  const asked = !!ed.asked[id];

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <StatusBar style="light" />
      <PageTop title={p.t} sub={`with ${me} · v${p.v} approved`} right={<IconButton name="more" label="More" onPress={() => openSheet(<EdMoreSheet id={id} />)} />} />
      <ScrollView contentContainerStyle={[styles.pad, { paddingBottom: 40 + insets.bottom }]}>
        <EdVideo project={p.project} tag={`v${p.v} · final`} play />
        <Text style={[edStyles.t20, { marginTop: 20, marginBottom: 4 }]}>v{p.v} approved</Text>
        <Text style={edStyles.meta}>
          {me} approved it on {p.paid}.
        </Text>
        {/* Real accounts: the real payment (023). The demo account keeps its sample card. */}
        {!isDemo && payment && (
          <View style={styles.card}>
            <Text style={edStyles.meta}>{payment.status === 'released' ? 'Paid to you' : 'Payment'}</Text>
            <Text style={[edStyles.disp44, { marginVertical: 2, paddingTop: 2 }]}>{centsUsd(payment.amount_cents)}</Text>
            <Text style={edStyles.meta}>{statusLabel(payment, true)}</Text>
          </View>
        )}
        {isDemo && !m.free && (
          <View style={styles.card}>
            <Text style={edStyles.meta}>Paid to you</Text>
            <Text style={[edStyles.disp44, { marginVertical: 2, paddingTop: 2 }]}>{usd(m.onApproval)}</Text>
            <Text style={edStyles.meta}>
              Arrived {p.paid} · total {usd(m.price)}
            </Text>
          </View>
        )}
        <View style={styles.lock}>
          <Icon name="lock" size={20} />
          <Text style={[edStyles.meta, styles.flex]}>{me} owns the final video. Only she can download or post it.</Text>
        </View>
        <SecButton
          label={asked ? `Asked ${me}` : `Ask ${me} to show it in my reels`}
          icon={asked ? 'check' : 'video'}
          disabled={asked}
          onPress={() => askShow(id)}
          style={{ marginTop: 16 }}
        />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Color.black },
  pad: { paddingHorizontal: Space.screenEdge },
  flex: { flex: 1, minWidth: 0 },
  card: { backgroundColor: Color.surface, borderRadius: 12, padding: 16, marginTop: 14 },
  lock: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, marginTop: 10, borderRadius: 12, backgroundColor: Color.surface },
});
