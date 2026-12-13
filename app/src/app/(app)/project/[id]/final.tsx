/**
 * Final (prototype V.final): the approved video, quality toggle, Download, Post to social,
 * and what was paid to the editor. AI 4K is real (lib/upscale.ts): Upscale to 4K → "Upscaling
 * to 4K · takes a few minutes" (live) → "4K ready" → Download saves the 4K copy.
 */
import { BlurView } from 'expo-blur';
import { Image, type ImageSource } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { cachedVideo } from '@/lib/storage';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Share, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Avatar, BigButton, IconButton, Seg, Tag } from '@/components/brand/bits';
import { Icon } from '@/components/brand/icons';
import { PageTop } from '@/components/brand/top-bar';
import { DownloadOverlay } from '@/components/review/download-overlay';
import { ProjectMissing } from '@/components/brand/project-missing';
import { Color, Font, Space } from '@/constants/brand';
import { planOf } from '@/lib/me';
import { editorName } from '@/lib/projects';
import { useIsDemo } from '@/lib/account';
import { centsUsd, statusLabel, useProjectPayment } from '@/lib/payments';
import { money, usd, versionPicture, versionVideoUrl } from '@/lib/review';
import { currentVersion, loadReview, useReviewData } from '@/lib/review-store';
import { startUpscale, UPSCALE_FAIL_TEXT, UPSCALE_MAX_SECONDS, upscaleCost, useUpscaleJob } from '@/lib/upscale';
import { useAuth } from '@/providers/auth-provider';
import { useOverlay } from '@/providers/overlay-provider';
import { useProject } from '@/providers/projects-provider';

function FinalVideo({ url, poster }: { url: string; poster: ImageSource | null }) {
  const player = useVideoPlayer(cachedVideo(url), (p) => p.play());
  // Shown whole, any shape, centred on the plain box (no blur), like a phone editor's canvas.
  return (
    <>
      <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="contain" nativeControls />
    </>
  );
}

export default function FinalScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const isDemo = useIsDemo();
  const { payment } = useProjectPayment(id);
  const p = useProject(id);
  const data = useReviewData(id);
  const cur = currentVersion(data);
  const [pic, setPic] = useState<ImageSource | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [quality, setQuality] = useState(0);
  const [downloading, setDownloading] = useState(false);
  const [job, setJob] = useUpscaleJob(cur?.id);
  const [starting, setStarting] = useState(false);
  const { profile, reloadProfile } = useAuth();
  const { toast } = useOverlay();

  useEffect(() => {
    if (!data.versions.length) loadReview(id);
  }, [id, data.versions.length]);
  useEffect(() => {
    if (!cur) return;
    versionPicture(cur).then(setPic);
    versionVideoUrl(cur).then(setUrl);
  }, [cur]);

  if (!p) return <ProjectMissing />;
  const m = money(p);

  const svip = planOf(profile) === 'svip';
  const cost = upscaleCost(cur?.duration_seconds);
  const left = profile?.ai_credits ?? 0;
  const tooLong = (cur?.duration_seconds ?? 0) > UPSCALE_MAX_SECONDS;
  const canUpscale = !!cur && cur.media_kind === 'video' && !/^sample(-video)?:/.test(cur.video_path);
  const k4 = quality === 1;
  const ready4k = job?.status === 'done' && !!job.output_path;
  const working = job?.status === 'queued';

  async function upscale() {
    if (!cur || starting) return;
    setStarting(true);
    const r = await startUpscale(cur.id);
    setStarting(false);
    if (r.job) {
      setJob(r.job);
      reloadProfile(); // credits went down
      if (r.job.status === 'queued') toast('Upscaling to 4K · takes a few minutes');
      return;
    }
    toast(r.fail === 'credits' ? `${UPSCALE_FAIL_TEXT.credits} · uses ${cost}, you have ${left}` : UPSCALE_FAIL_TEXT[r.fail ?? 'busy'], undefined, false);
    if (r.fail === 'credits') router.push('/credits');
  }

  const sub4k = svip
    ? 'Included on SVIP · ready in a few minutes'
    : `Uses ${cost} AI credit${cost === 1 ? '' : 's'} · 1 a second · you have ${left}`;

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <StatusBar style="light" />
      <PageTop title={p.name} sub={`v${p.current_version} approved`} right={<IconButton name="share" size={22} label="Share" onPress={() => Share.share(url && /^https?:/.test(url) ? { message: `${p.name} · watch the final: ${url}`, url } : { message: `${p.name} · made on Duoreels: https://duoreels.app` }).catch(() => {})} />} />
      <ScrollView contentContainerStyle={[styles.pad, { paddingBottom: 40 + insets.bottom }]}>
        <View style={styles.video}>
          {pic && <Image source={pic} style={StyleSheet.absoluteFill} contentFit="contain" />}
          {playing && url && <FinalVideo url={url} poster={pic} />}
          <Tag label="Approved · final" tone="violet" height={24} style={styles.tag} />
          {!playing && (
            <Pressable accessibilityRole="button" accessibilityLabel="Play" onPress={() => url && setPlaying(true)} style={styles.play}>
              <BlurView intensity={20} tint="dark" style={StyleSheet.absoluteFill} />
              <Icon name="play" size={28} />
            </Pressable>
          )}
        </View>

        <Seg options={[['0', 'Original · 1080p'], ['1', 'AI 4K', 'spark']] as const} value={String(quality) as '0' | '1'} onChange={(v) => setQuality(Number(v))} style={{ marginTop: 14 }} />

        {k4 && (
          <View style={styles.card}>
            <View style={styles.k4Icon}>{working || starting ? <ActivityIndicator color={Color.violet} /> : <Icon name={ready4k ? 'check' : 'spark'} size={20} color={Color.violet} />}</View>
            <View style={styles.flex}>
              <Text style={styles.rowTitle}>{ready4k ? '4K ready' : working ? 'Upscaling to 4K · takes a few minutes' : 'AI 4K'}</Text>
              <Text style={styles.meta}>
                {ready4k
                  ? 'Download saves the 4K copy to Photos'
                  : working
                    ? 'We’ll show it here when it’s done'
                    : !canUpscale
                      ? 'Works on uploaded videos'
                      : tooLong
                        ? 'Works on videos up to 3 minutes'
                        : job?.status === 'failed'
                          ? 'Last try didn’t work · credits given back'
                          : sub4k}
              </Text>
            </View>
          </View>
        )}

        <View style={{ marginTop: 12 }}>
          {k4 && !ready4k ? (
            <BigButton
              label={working ? 'Upscaling…' : 'Upscale to 4K'}
              icon="spark"
              loading={starting}
              disabled={working || !canUpscale || tooLong || job === undefined}
              onPress={upscale}
            />
          ) : (
            <BigButton label="Download" icon="dl" onPress={() => cur && setDownloading(true)} />
          )}
        </View>

        <Pressable accessibilityRole="button" onPress={() => router.push(`/project/${id}/post`)} style={({ pressed }) => [styles.row, pressed && { backgroundColor: '#26262A' }]}>
          <View style={styles.flex}>
            <Text style={styles.rowTitle}>Post to social</Text>
            <Text style={styles.meta}>Optional · cover, caption, apps</Text>
          </View>
          <View style={{ flexDirection: 'row', gap: 4 }}>
            {['T', 'R', 'S'].map((x) => (
              <View key={x} style={styles.app}>
                <Text style={styles.appText}>{x}</Text>
              </View>
            ))}
          </View>
          <Icon name="chev" size={18} />
        </Pressable>

        {/* The real payment (023); the demo account keeps its sample line. */}
        {!isDemo && payment && (
          <Pressable accessibilityRole="button" onPress={() => router.push({ pathname: '/payment/[id]', params: { id: payment.id } })} style={({ pressed }) => [styles.card, pressed && { opacity: 0.8 }]}>
            <Avatar k={p.editor_keys[0] ?? 'L'} size={34} />
            <View style={styles.flex}>
              <Text style={styles.rowTitle}>
                {centsUsd(payment.amount_cents)} · {editorName(p)}
              </Text>
              <Text style={styles.meta}>{statusLabel(payment)} · receipt</Text>
            </View>
            <Icon name="chev" size={18} />
          </Pressable>
        )}
        {isDemo && !m.free && (
          <View style={styles.card}>
            <Avatar k={p.editor_keys[0] ?? 'L'} size={34} />
            <View style={styles.flex}>
              <Text style={styles.rowTitle}>
                {usd(m.onApproval)} released to {editorName(p)}
              </Text>
              <Text style={styles.meta}>Paid when you approved · receipt in Me</Text>
            </View>
          </View>
        )}
      </ScrollView>
      {downloading && cur && (
        <DownloadOverlay
          version={k4 && ready4k ? { ...cur, video_path: job!.output_path! } : cur}
          quality={k4 && ready4k ? '4K' : '1080p'}
          projectName={p.name}
          onClose={() => setDownloading(false)}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Color.black },
  pad: { paddingHorizontal: Space.screenEdge },
  flex: { flex: 1, minWidth: 0 },
  video: { aspectRatio: 9 / 12, borderRadius: 10, overflow: 'hidden', backgroundColor: Color.surface },
  tag: { position: 'absolute', left: 10, top: 12 },
  play: {
    position: 'absolute',
    left: '50%',
    top: '50%',
    marginLeft: -32,
    marginTop: -32,
    width: 64,
    height: 64,
    borderRadius: 32,
    overflow: 'hidden',
    backgroundColor: 'rgba(0,0,0,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 12, backgroundColor: Color.surface, marginTop: 12 },
  rowTitle: { fontFamily: Font.semibold, fontSize: 15, lineHeight: 20, color: Color.white },
  meta: { fontFamily: Font.regular, fontSize: 14, lineHeight: 20, color: Color.meta },
  app: { width: 22, height: 22, borderRadius: 6, backgroundColor: Color.control, alignItems: 'center', justifyContent: 'center' },
  appText: { fontFamily: Font.bold, fontSize: 14, lineHeight: 18, color: Color.white },
  k4Icon: { width: 34, height: 34, borderRadius: 17, backgroundColor: Color.control, alignItems: 'center', justifyContent: 'center' },
  card: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 12, backgroundColor: Color.surface, marginTop: 12 },
});
