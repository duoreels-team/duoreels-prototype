/**
 * Editor sheets (prototype 2edde01 / 5abbea3): edMoreSheet (⋯ on a project), Ask for more
 * time, Price an extra round, Upload v1, a reference full size — plus the editor's path
 * dots (edPath: Brief · v1…vN · Paid) and the footage line used by the project page.
 * The accent is Color.violet (blue in the editor view).
 */
import { Image } from 'expo-image';
import { router, type Href } from 'expo-router';
import { cachedVideo } from '@/lib/storage';
import { useVideoPlayer, VideoView } from 'expo-video';
import { Fragment, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { Avatar, BigButton, Chip, Toggle } from '@/components/brand/bits';
import { Icon, type IconName } from '@/components/brand/icons';
import { edStyles, List, Row, SecButton } from '@/components/editor/ed-bits';
import { WebSheet } from '@/components/editor/web-sheet';
import { shortLink, webLink } from '@/lib/links';
import { FootageSheet } from '@/components/project/files';
import { Color, Font, themed } from '@/constants/brand';
import { edView, type EdP } from '@/lib/ed-projects';
import { setEd } from '@/lib/ed-state';
import { gb } from '@/lib/me';
import { creatorKey, creatorName, isDemoMe } from '@/lib/people';
import { versionFile } from '@/lib/download';
import { parseMoney, usd, versionVideoUrl } from '@/lib/review';
import { currentVersion, getReview, loadReview } from '@/lib/review-store';
import { useProjectFiles } from '@/lib/project-files';
import { useCover } from '@/lib/projects';
import { useAuth } from '@/providers/auth-provider';
import { useOverlay } from '@/providers/overlay-provider';
import { useProject, useProjects } from '@/providers/projects-provider';

/**
 * The creator's name as the editor sees it: the project owner's real first name (020). The
 * demo account plays both sides, so there it stays your own name, like the prototype.
 */
export function useCreatorName(id?: string) {
  const { profile } = useAuth();
  const p = useProject(id);
  const mine = profile?.name || 'Your creator';
  return p ? creatorName(p, mine) : isDemoMe() ? mine : 'your creator';
}

/** One project as the editor sees it (null while it loads). */
export function useEdP(id: string): EdP | null {
  const p = useProject(id);
  const me = useCreatorName(id);
  return p ? edView(p, me) : null;
}

/** Footage on a project: is it in, and "14 clips · 3.1 GB". */
export function useFootage(id: string) {
  const files = useProjectFiles(id);
  const clips = files.rows.filter((r) => r.kind === 'clip');
  const bytes = clips.reduce((s, r) => s + (r.size_bytes ?? 0), 0);
  const label = clips.length ? `${clips.length} clip${clips.length === 1 ? '' : 's'}${bytes ? ` · ${gb(bytes)}` : ''}` : '';
  return { ready: files.status !== 'loading', in: clips.length > 0, label };
}

/** "Asked <creator> · it shows on your page when she says yes" (prototype act.edShowReel). */
export function useAskShowReel(projectId?: string) {
  const { toast } = useOverlay();
  const me = useCreatorName(projectId);
  return (id: string) => {
    setEd((s) => ({ asked: { ...s.asked, [id]: true } }));
    toast(`Asked ${me} · it shows on your page when she says yes`);
  };
}

/* ---------- .edvid: 64 % wide, 9:16, cover photo, version tag, play ---------- */

export function EdVideo({ project, tag, play }: { project: EdP['project']; tag: string; play?: boolean }) {
  const cover = useCover(project);
  const [on, setOn] = useState(false);
  // The latest version, played right here (a real file, or the demo's bundled clip).
  const [src, setSrc] = useState<string | number | null>(null);
  const { toast } = useOverlay();
  async function toggle() {
    if (src !== null) return setOn((x) => !x);
    if (getReview(project.id).status !== 'ready') await loadReview(project.id);
    const v = currentVersion(getReview(project.id));
    if (!v) return toast('No version to play yet', undefined, false);
    const file = versionFile(v, project.name);
    const next = file.kind === 'bundled' && file.ext === 'mp4' ? file.mod : await versionVideoUrl(v);
    if (!next) return toast('This version is a picture · nothing to play', undefined, false);
    setSrc(next);
    setOn(true);
  }
  return (
    <View style={styles.edvid}>
      {cover && <Image source={cover} style={StyleSheet.absoluteFill} contentFit="cover" />}
      {src !== null && <EdPlayer source={src} on={on} onEnd={() => setOn(false)} />}
      <View style={styles.vtag}>
        <Text style={styles.vtagText}>{tag}</Text>
      </View>
      {play && (
        <Pressable accessibilityRole="button" accessibilityLabel={on ? 'Pause' : 'Play'} onPress={toggle} style={styles.pbtn}>
          <Icon name={on ? 'pause' : 'play'} size={28} />
        </Pressable>
      )}
    </View>
  );
}

function EdPlayer({ source, on, onEnd }: { source: string | number; on: boolean; onEnd: () => void }) {
  const player = useVideoPlayer(cachedVideo(source), (pl) => {
    pl.loop = false;
  });
  useEffect(() => {
    if (on) player.play();
    else player.pause();
  }, [on, player]);
  useEffect(() => {
    const sub = player.addListener('playToEnd', onEnd);
    return () => sub.remove();
  }, [player, onEnd]);
  return <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="contain" nativeControls={false} />;
}

/* ---------- path dots (prototype edPath) ---------- */

export function EdPath({ p }: { p: EdP }) {
  const n = Math.max(p.rounds, p.v + 1);
  const steps = ['Brief', ...Array.from({ length: n }, (_, i) => `v${i + 1}`), 'Paid'];
  const cur = p.st === 'wait' ? p.v : p.v + 1;
  const who = p.st === 'wait' ? creatorKey(p.project) : (p.project.editor_keys[0] ?? 'L');
  return (
    <View style={styles.path}>
      {steps.map((s, i) => {
        const st = i < cur ? 'ok' : i === cur ? 'now' : 'next';
        return (
          <Fragment key={s}>
            {i > 0 && <View style={[styles.ln, i <= cur && { backgroundColor: Color.meta }]} />}
            <View style={styles.st}>
              <View style={[styles.c, st === 'ok' && styles.cOk, st === 'now' && styles.cNow, st === 'next' && styles.cNext]}>
                {st === 'ok' && <Icon name="check" size={13} strokeWidth={2.4} />}
                {st === 'now' && <Avatar k={who} size={26} />}
              </View>
              <Text style={[styles.stText, st === 'now' && styles.stNow]}>{s}</Text>
            </View>
          </Fragment>
        );
      })}
    </View>
  );
}

/* ---------- ⋯ on a project (prototype edMoreSheet) ---------- */

export function EdMoreSheet({ id }: { id: string }) {
  const p = useEdP(id);
  const me = useCreatorName(id);
  const cover = useCover(p?.project ?? { cover_image: null });
  const foot = useFootage(id);
  const { openSheet, closeSheet } = useOverlay();
  const { update } = useProjects();
  const askShow = useAskShowReel(id);
  if (!p) return null;
  const done = p.st === 'done';
  const go = (path: Href) => {
    closeSheet();
    router.push(path);
  };

  const rows: [IconName, string, string, () => void][] = done
    ? [
        ['chat', `Message ${me}`, '', () => go(`/thread/${creatorKey(p.project)}`)],
        [
          'video',
          'Ask to show it in my reels',
          `Shows on your page once ${me} says yes`,
          () => {
            closeSheet();
            askShow(id);
          },
        ],
        ['doc', 'Brief and terms', `${usd(p.price)} · ${p.v} versions`, () => go(`/ed-brief/${id}`)],
      ]
    : [
        ['doc', 'Brief and terms', `${usd(p.price)} · version ${p.round} of ${p.rounds}`, () => go(`/ed-brief/${id}`)],
        ['footage', 'Footage', foot.in ? 'Save to Files' : 'Not in yet', () => openSheet(<FootageSheet projectId={id} />)],
        ['chat', `Message ${me}`, '', () => go(`/thread/${creatorKey(p.project)}`)],
        ...(p.st === 'wait' ? [] : ([['clock', 'Ask for more time', `v${p.v + 1} due ${p.due}`, () => openSheet(<MoreTimeSheet id={id} />)]] as [IconName, string, string, () => void][])),
        ['laptop', 'Open on a computer', shortLink(webLink(p.project)), () => openSheet(<WebSheet project={p.project} />)],
      ];

  return (
    <View>
      <View style={styles.head}>
        <View style={styles.thumb}>{cover && <Image source={cover} style={StyleSheet.absoluteFill} contentFit="cover" />}</View>
        <View style={styles.flex}>
          <Text style={edStyles.t17} numberOfLines={1}>
            {p.t}
          </Text>
          <Text style={edStyles.meta}>
            With {me} · {done ? `${p.price === 0 ? 'done' : 'paid'} ${p.paid}` : `version ${p.round} of ${p.rounds} · ${p.st === 'wait' ? 'reviewing' : `due ${p.due}`}`}
          </Text>
        </View>
      </View>
      {!done && <EdPath p={p} />}
      <List inSheet style={{ marginTop: 12 }}>
        {rows.map(([icon, title, sub, onPress], i) => (
          <Row key={title} first={i === 0} icon={icon} title={title} sub={sub || undefined} onPress={onPress} />
        ))}
      </List>
      <List inSheet style={{ marginTop: 12 }}>
        <Row
          first
          icon="bell"
          title="Notifications"
          sub="Notes, approvals and payouts"
          right={<Toggle label="Notifications" on={p.project.notifications} onChange={(on) => update(id, { notifications: on })} />}
        />
      </List>
    </View>
  );
}

/* ---------- Ask for more time (prototype act.edMoreTime) ---------- */

export function MoreTimeSheet({ id }: { id: string }) {
  const p = useEdP(id);
  const me = useCreatorName(id);
  const { closeSheet, toast } = useOverlay();
  const [days, setDays] = useState(1);
  const [why, setWhy] = useState('');
  if (!p) return null;
  return (
    <View>
      <Text style={[edStyles.t20, { marginTop: 4, marginBottom: 4 }]}>Ask for more time</Text>
      <Text style={[edStyles.meta, { marginBottom: 14 }]}>
        {p.t} · v{p.v + 1} due {p.due}. {me} says yes or no.
      </Text>
      <View style={styles.chips}>
        {[1, 2, 3].map((n) => (
          <Chip key={n} label={`+${n} day${n > 1 ? 's' : ''}`} height={36} on={days === n} onPress={() => setDays(n)} />
        ))}
      </View>
      <TextInput
        value={why}
        onChangeText={setWhy}
        multiline
        placeholder="Why, in one line (optional)"
        placeholderTextColor={Color.meta}
        selectionColor={Color.violet}
        keyboardAppearance="dark"
        accessibilityLabel="Why, in one line"
        style={[styles.field, styles.area, { marginTop: 14 }]}
      />
      <BigButton
        label={`Send to ${me}`}
        style={{ marginTop: 14 }}
        onPress={() => {
          closeSheet();
          toast(`Asked ${me} for ${days} more day${days > 1 ? 's' : ''}`);
        }}
      />
    </View>
  );
}

/* ---------- Price an extra round (prototype act.edExtra) ---------- */

export function ExtraRoundSheet({ id }: { id: string }) {
  const p = useEdP(id);
  const me = useCreatorName(id);
  const { closeSheet, toast } = useOverlay();
  const [amount, setAmount] = useState('30');
  if (!p) return null;
  const left = Math.max(0, p.rounds - p.round);
  return (
    <View>
      <Text style={[edStyles.t20, { marginTop: 4, marginBottom: 4 }]}>Price an extra round</Text>
      <Text style={[edStyles.meta, { marginBottom: 14 }]}>
        {p.t} has {left} version{left === 1 ? '' : 's'} left. Offer one more in case {me} wants it.
      </Text>
      <View style={[styles.field, styles.money]}>
        <Text style={edStyles.meta}>$</Text>
        <TextInput
          value={amount}
          onChangeText={(t) => setAmount(t.replace(/[^0-9.,]/g, ''))}
          onBlur={() => setAmount(String(parseMoney(amount, 30)))}
          keyboardType="decimal-pad"
          inputMode="decimal"
          selectionColor={Color.violet}
          keyboardAppearance="dark"
          accessibilityLabel="Price for one more round"
          style={styles.moneyInput}
        />
      </View>
      <BigButton
        label="Send offer"
        style={{ marginTop: 14 }}
        onPress={() => {
          closeSheet();
          toast(`Offer sent to ${me} · ${usd(parseMoney(amount, 30))} for 1 more round`);
        }}
      />
    </View>
  );
}

/* ---------- Upload v1 (prototype act.edUpGen) ---------- */

export function UploadFirstSheet({ id, onPhone }: { id: string; onPhone: () => void }) {
  const p = useEdP(id);
  const me = useCreatorName(id);
  const { openSheet } = useOverlay();
  if (!p) return null;
  return (
    <View>
      <Text style={[edStyles.t20, { marginTop: 2, marginBottom: 4 }]}>Upload v{p.v + 1}</Text>
      <Text style={[edStyles.meta, { marginBottom: 14 }]}>
        {p.t} · version {p.round} of {p.rounds} · {me} gets it right away
      </Text>
      <Pressable accessibilityRole="button" accessibilityLabel="Choose from your phone" onPress={onPhone} style={({ pressed }) => [styles.drop, pressed && { backgroundColor: Color.control }]}>
        <Icon name="upload" size={28} strokeWidth={1.6} />
        <Text style={[edStyles.lab, { fontSize: 16 }]}>Choose from your phone</Text>
        <Text style={edStyles.meta}>Photos or Files · .mov .mp4 · up to 4 GB</Text>
      </Pressable>
      <SecButton label="Upload from a computer" icon="laptop" onPress={() => openSheet(<WebSheet project={p.project} />)} style={{ marginTop: 10 }} />
    </View>
  );
}

/* ---------- a reference, full size (prototype act.edRef) ---------- */

export function RefSheet({ source, projectId }: { source: number; projectId?: string }) {
  const me = useCreatorName(projectId);
  return (
    <View>
      <View style={styles.refBig}>
        <Image source={source} style={StyleSheet.absoluteFill} contentFit="cover" />
      </View>
      <Text style={[edStyles.meta, { textAlign: 'center', marginTop: 10 }]}>Reference from {me}</Text>
    </View>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    flex: { flex: 1, minWidth: 0 },
    head: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 4, marginBottom: 14 },
    thumb: { width: 42, height: 56, borderRadius: 8, overflow: 'hidden', backgroundColor: Color.control },
    path: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', marginTop: 12, marginBottom: 4 },
    ln: { flex: 1, height: 1.5, marginTop: 13, backgroundColor: '#3A3A42' },
    st: { width: 44, alignItems: 'center', gap: 6 },
    c: { width: 26, height: 26, borderRadius: 13, borderWidth: 1.5, borderColor: '#4A4A52', alignItems: 'center', justifyContent: 'center' },
    cOk: { backgroundColor: Color.control, borderColor: Color.control },
    cNow: { borderWidth: 0 },
    cNext: { borderStyle: 'dashed' },
    stText: { fontFamily: Font.medium, fontSize: 14, lineHeight: 18, color: Color.meta },
    stNow: { fontFamily: Font.semibold, color: Color.white },
    chips: { flexDirection: 'row', gap: 8 },
    field: { borderRadius: 8, paddingHorizontal: 14, paddingVertical: 13, backgroundColor: Color.control, borderWidth: 1.5, borderColor: 'transparent', fontFamily: Font.regular, fontSize: 15, lineHeight: 22, color: Color.white },
    area: { minHeight: 70, textAlignVertical: 'top' },
    money: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 0, height: 50 },
    moneyInput: { flex: 1, height: 48, fontFamily: Font.semibold, fontSize: 17, color: Color.white, padding: 0 },
    drop: { borderWidth: 1.5, borderStyle: 'dashed', borderColor: '#3A3A42', borderRadius: 12, paddingVertical: 22, paddingHorizontal: 14, alignItems: 'center', gap: 8 },
    edvid: { width: '64%', aspectRatio: 9 / 16, alignSelf: 'center', marginTop: 4, overflow: 'hidden', backgroundColor: Color.surface },
    vtag: { position: 'absolute', left: 8, top: 8, height: 24, paddingHorizontal: 9, borderRadius: 6, justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.55)' },
    vtagText: { fontFamily: Font.mono, fontSize: 13, lineHeight: 16, color: Color.white },
    pbtn: { position: 'absolute', left: '50%', top: '50%', marginLeft: -28, marginTop: -28, width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.45)' },
    refBig: { aspectRatio: 9 / 16, maxHeight: 480, alignSelf: 'center', height: 480, borderRadius: 0, overflow: 'hidden', backgroundColor: Color.control },
  }),
);
