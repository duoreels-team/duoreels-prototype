/**
 * Plan and storage (prototype V.plan, 2c64f23): storage hero (big number, split bar,
 * key), the VIP and SVIP cards ("Your plan" on yours), "Try SVIP free" (starts the
 * 7-day trial on your profile, nothing is charged), Download all finals.
 */
import { LinearGradient } from 'expo-linear-gradient';
import { StatusBar } from 'expo-status-bar';
import { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BigButton, Tag } from '@/components/brand/bits';
import { VipIcon } from '@/components/brand/icons';
import { PageTop } from '@/components/brand/top-bar';
import { Color, Font, Space, themed } from '@/constants/brand';
import { downloadVersion, SaveError } from '@/lib/download';
import { gb, planOf, PLANS, useSaveProfile, useStorage, type PlanKey } from '@/lib/me';
import type { Version } from '@/lib/review';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/providers/auth-provider';
import { useSaveFailed } from '@/lib/save-feedback';
import { useOverlay } from '@/providers/overlay-provider';
import { useProjects } from '@/providers/projects-provider';

const KEYS: ('vip' | 'svip')[] = ['vip', 'svip'];
const WHO = { vip: 'For creators', svip: 'For studios' };
const MORE = { vip: '1 seat · unlimited projects', svip: '3 seats · AI 4K included' };

/** "12.4": when the trial or month ends. */
function untilDot(iso?: string | null) {
  const d = iso ? new Date(iso) : new Date(Date.now() + 30 * 86400000);
  return `${d.getMonth() + 1}.${d.getDate()}`;
}

/** Trials last 7 days. */
function inSevenDays() {
  return new Date(Date.now() + 7 * 86400000).toISOString();
}






/* ---------- the page ---------- */

export default function PlanScreen() {
  const insets = useSafeAreaInsets();
  const { profile } = useAuth();
  const { projects } = useProjects();
  const { toast } = useOverlay();
  const saveFailed = useSaveFailed();
  const save = useSaveProfile();
  const storage = useStorage();
  const [saving, setSaving] = useState(false);
  const cur = planOf(profile);
  const P = PLANS[cur];

  async function choose(k: PlanKey) {
    const credits = PLANS[k].credits;
    const err = await save({
      plan: k,
      trial_ends_at: k === 'free' ? null : inSevenDays(),
      // AI credits follow the plan (SVIP is unlimited, so the number isn't used).
      ...(credits !== null ? { ai_credits: credits } : {}),
    });
    toast(err ?? (k === 'free' ? 'Back on Free' : `${PLANS[k].tier} trial started · no payment is taken`));
  }


  async function downloadAll() {
    const done = projects.filter((p) => p.status === 'done' && p.current_version > 0);
    if (!done.length) {
      toast('No finals yet · approve a project first', undefined, false);
      return;
    }
    setSaving(true);
    const { data } = await supabase
      .from('versions')
      .select('id, project_id, number, video_path, thumb_path, media_kind, duration_seconds, by_key, created_at')
      .in('project_id', done.map((p) => p.id));
    const finals = done
      .map((p) => ({ p, v: ((data as Version[]) ?? []).filter((v) => v.project_id === p.id).sort((a, b) => b.number - a.number)[0] }))
      .filter((x) => x.v);
    let ok = 0;
    let lastError: unknown = null;
    for (let i = 0; i < finals.length; i++) {
      toast(`Saving ${i + 1} of ${finals.length}… · ${finals[i].p.name}`, undefined, false, 60000);
      try {
        if ((await downloadVersion(finals[i].v, finals[i].p.name, () => {}).done) === 'saved') ok += 1;
      } catch (e) {
        lastError = e;
        // No access / not on a phone / phone full: the rest would fail the same way.
        if (e instanceof SaveError && ['permission', 'web', 'storage'].includes(e.code)) break;
      }
    }
    setSaving(false);
    if (!ok && lastError) saveFailed(lastError);
    else toast(ok === finals.length ? `Saved ${ok} final${ok === 1 ? '' : 's'} to Photos` : `Saved ${ok} of ${finals.length} finals to Photos`);
  }


  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <StatusBar style="light" />
      <PageTop title="Plan and storage" />
      <ScrollView contentContainerStyle={[styles.pad, { paddingBottom: 40 + insets.bottom }]}>
        <View style={[styles.card, styles.stohero]}>
          <Text style={styles.meta}>Storage</Text>
          <View style={styles.big}>
            <Text style={styles.bigNum}>{storage.loading ? '…' : gb(storage.total)}</Text>
            <Text style={styles.meta}>of {P.gbLabel}</Text>
          </View>
          <View style={styles.stobar}>
            {[
              [storage.other, Color.violet],
              [storage.footage, Color.text2],
              [storage.notes, Color.meta],
            ].map(([bytes, c], i) => (
              <View key={i} style={{ width: `${Math.min(100, ((bytes as number) / (P.gb * 1e9)) * 100)}%`, minWidth: (bytes as number) > 0 ? 2 : 0, backgroundColor: c as string }} />
            ))}
          </View>
          <View style={styles.stokey}>
            {(
              [
                ['Versions', storage.other, Color.violet],
                ['Footage', storage.footage, Color.text2],
                ['Notes and voice', storage.notes, Color.meta],
              ] as const
            ).map(([label, bytes, c]) => (
              <View key={label} style={styles.key}>
                <View style={[styles.keyDot, { backgroundColor: c }]} />
                <Text style={styles.keyText}>
                  {label} {gb(Math.max(0, bytes))}
                </Text>
              </View>
            ))}
          </View>
          <Text style={[styles.meta, { marginTop: 12 }]}>Projects stay until your storage is full.</Text>
        </View>

        <Text style={styles.sec}>PLANS</Text>
        <View style={{ gap: 12 }}>
          {KEYS.map((k) => {
            const T = PLANS[k];
            const on = cur === k;
            return (
              <View key={k} style={[styles.plancard, on && styles.plancardOn]}>
                {on && <LinearGradient colors={['#2A1D55', Color.surface]} start={{ x: 0, y: 0 }} end={{ x: 0.7, y: 0.7 }} style={StyleSheet.absoluteFill} />}
                <VipIcon tier={k} size={44} />
                <View style={styles.tx}>
                  <View style={styles.nm}>
                    <Text style={styles.nmText}>{T.tier}</Text>
                    {on && <Tag label="Your plan" tone="violet" height={22} />}
                  </View>
                  <Text style={styles.sub}>
                    {WHO[k]} · {T.price}/mo · {T.gbLabel}
                  </Text>
                  <Text style={[styles.meta, { marginTop: 2 }]}>
                    {MORE[k]} · {on ? `Renews ${untilDot(profile?.trial_ends_at)}` : '7 days free'}
                  </Text>
                </View>
              </View>
            );
          })}
        </View>

        <BigButton label="Try SVIP free" disabled={cur === 'svip'} onPress={() => choose('svip')} style={{ marginTop: 24 }} />
        <Text style={[styles.meta, { textAlign: 'center', marginTop: 8 }]}>7 days, then $19.99/mo · cancel any time</Text>

        <BigButton label={saving ? 'Saving finals…' : 'Download all finals'} icon="dl" tone="control" loading={saving} onPress={downloadAll} style={{ marginTop: 24 }} />
      </ScrollView>
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  stohero: { padding: 16, marginTop: 4 },
  big: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  bigNum: { fontFamily: Font.display, fontSize: 44, lineHeight: 46, paddingTop: 4, color: Color.white },
  stobar: { flexDirection: 'row', gap: 2, height: 8, borderRadius: 8, overflow: 'hidden', backgroundColor: Color.control, marginTop: 14, marginBottom: 12 },
  stokey: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 14, rowGap: 6 },
  key: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  keyDot: { width: 8, height: 8, borderRadius: 4 },
  keyText: { fontFamily: Font.semibold, fontSize: 13, lineHeight: 18, color: Color.text2 },
  plancard: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16, borderRadius: 16, backgroundColor: Color.surface, borderWidth: 1.5, borderColor: Color.control, overflow: 'hidden' },
  plancardOn: { borderColor: Color.violet },
  tx: { flex: 1, minWidth: 0 },
  nm: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  nmText: { fontFamily: Font.display, fontSize: 28, lineHeight: 30, paddingTop: 3, letterSpacing: 0.5, color: Color.white },
  sub: { fontFamily: Font.semibold, fontSize: 14, lineHeight: 20, color: Color.text2, marginTop: 6 },
  screen: { flex: 1, backgroundColor: Color.black },
  pad: { paddingHorizontal: Space.screenEdge },
  card: { borderRadius: 12, backgroundColor: Color.surface, overflow: 'hidden' },
  meta: { fontFamily: Font.regular, fontSize: 14, lineHeight: 20, color: Color.meta },
  sec: { fontFamily: Font.semibold, fontSize: 14, lineHeight: 20, letterSpacing: 1.4, color: Color.meta, marginTop: 22, marginBottom: 10 },
}));
