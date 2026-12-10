/**
 * Notes live on the frame (prototype annHTML / showAnns, ec935ac + 2c64f23): while the
 * video is paused, the notes at this moment are drawn where they were tapped.
 *  • text / range: a violet dot with a small glass callout (avatar, time, words)
 *  • voice: a glass pill (violet play, wave, length) that plays the clip, + the words
 *  • picture: a tilted card with the picture and the words (tap = full screen)
 *  • drawing: the drawing itself shows; the callout sits under it
 * Old notes without a spot sit in the middle near the top (50 %, 28 %).
 */
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { BlurView } from 'expo-blur';
import { Image } from 'expo-image';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { Avatar } from '@/components/brand/bits';
import { Icon } from '@/components/brand/icons';
import { MediaViewer } from '@/components/project/files';
import { Color, Font, themed } from '@/constants/brand';
import { fmt, fmtRange, type Note } from '@/lib/review';
import { useSignedUrl } from '@/lib/storage';

const BARS = [6, 11, 15, 9, 14, 7, 12, 16, 8, 11, 5, 9];

function Callout({ n, x, y, dy, w, h, more = 0, onOpen }: { n: Note; x: number; y: number; dy: number; w: number; h: number; more?: number; onOpen?: (n: Note) => void }) {
  if (!n.body) return null;
  // left: clamp(6, x − 75, width − 156)
  const left = Math.min(Math.max(6, (x / 100) * w - 75), w - 156);
  return (
    <View pointerEvents="box-none" style={[styles.callWrap, { left, top: (y / 100) * h + dy }]}>
      {/* More notes here: cards stacked behind this one, and how many in all. */}
      {more > 1 && <View pointerEvents="none" style={[styles.ghost, { transform: [{ translateX: 8 }, { translateY: 8 }] }]} />}
      {more > 0 && <View pointerEvents="none" style={[styles.ghost, { transform: [{ translateX: 4 }, { translateY: 4 }] }]} />}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={more ? `Open ${more + 1} notes at ${fmt(n.time_seconds)}` : `Open note at ${fmt(n.time_seconds)}`}
        disabled={!onOpen}
        onPress={() => onOpen?.(n)}
        style={[styles.call, n.done && !more && { opacity: 0.6 }]}>
        <BlurView intensity={30} tint="dark" style={StyleSheet.absoluteFill} />
        <Avatar k={n.by_key} size={18} />
        <View style={{ flexShrink: 1 }}>
          <Text style={styles.callTime}>{fmtRange(n)}</Text>
          <Text style={styles.callText} numberOfLines={4}>
            {n.body}
          </Text>
        </View>
      </Pressable>
      {more > 0 && <Count n={more + 1} style={{ position: 'absolute', top: -8, right: -8 }} />}
    </View>
  );
}

function Count({ n, style }: { n: number; style: object }) {
  return (
    <View pointerEvents="none" style={[styles.count, style]}>
      <Text style={styles.countText}>{n}</Text>
    </View>
  );
}

/** Notes whose spots nearly touch become one group: the newest shows, the rest stack behind it. */
function groupBySpot(notes: Note[]) {
  const groups: Note[][] = [];
  for (const n of notes) {
    const x = n.spot_x ?? 50;
    const y = n.spot_y ?? 28;
    const g = groups.find((g) => Math.abs((g[0].spot_x ?? 50) - x) < 22 && Math.abs((g[0].spot_y ?? 28) - y) < 16);
    if (g) g.push(n);
    else groups.push([n]);
  }
  return groups.map((g) => [...g].sort((a, b) => (b.created_at ?? '').localeCompare(a.created_at ?? '')));
}

function VoicePill({ n, x, y, w, h }: { n: Note; x: number; y: number; w: number; h: number }) {
  const url = useSignedUrl(n.audio_path);
  const player = useAudioPlayer(url ? { uri: url } : null);
  const st = useAudioPlayerStatus(player);
  const [pw, setPw] = useState(0);
  const len = Math.max(1, Math.round(st.duration || 0));
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={st.playing ? 'Pause voice note' : 'Play voice note'}
      onLayout={(e) => setPw(e.nativeEvent.layout.width)}
      onPress={() => {
        if (!url) return;
        if (st.playing) player.pause();
        else {
          if (st.didJustFinish || (st.duration && st.currentTime >= st.duration - 0.1)) player.seekTo(0);
          player.play();
        }
      }}
      style={[styles.voice, { left: (x / 100) * w - pw / 2, top: (y / 100) * h - 19 }]}>
      <BlurView intensity={30} tint="dark" style={StyleSheet.absoluteFill} />
      <View style={styles.pl}>
        <Icon name={st.playing ? 'pause' : 'play'} size={14} color={Color.black} />
      </View>
      <View style={styles.wave}>
        {BARS.map((b, i) => (
          <View key={i} style={[styles.waveBar, { height: st.playing ? b : Math.max(4, b * 0.6) }]} />
        ))}
      </View>
      <Text style={styles.mono}>{fmt(st.playing ? st.currentTime : len)}</Text>
    </Pressable>
  );
}

function PictureCard({ n, x, y, w, h }: { n: Note; x: number; y: number; w: number; h: number }) {
  const url = useSignedUrl(n.image_path);
  const [open, setOpen] = useState(false);
  return (
    <>
      <Pressable accessibilityRole="imagebutton" accessibilityLabel="Open picture" onPress={() => url && setOpen(true)} style={[styles.img, { left: (x / 100) * w - 43, top: (y / 100) * h - 62 }]}>
        {url && <Image source={{ uri: url }} style={styles.imgPic} contentFit="cover" />}
        {!!n.body && (
          <Text style={styles.imgText} numberOfLines={2}>
            {n.body}
          </Text>
        )}
      </Pressable>
      <MediaViewer media={open && url ? { kind: 'image', source: { uri: url } } : null} onClose={() => setOpen(false)} />
    </>
  );
}

/** onOpen: tap a note's words on the picture to open it in the notes list (reply, tick, edit). */
export function FrameNotes({ notes, hasDrawing, onOpen }: { notes: Note[]; hasDrawing: boolean; onOpen?: (n: Note) => void }) {
  const [size, setSize] = useState({ w: 0, h: 0 });
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none" onLayout={(e) => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
      {size.w > 0 &&
        groupBySpot(notes).map((group) => {
          const n = group[0];
          const more = group.length - 1;
          const x = n.spot_x ?? 50;
          const y = n.spot_y ?? 28;
          const { w, h } = size;
          return (
            <Animated.View key={n.id} entering={FadeIn.duration(300)} style={StyleSheet.absoluteFill} pointerEvents="box-none">
              {n.kind === 'voice' && n.audio_path ? (
                <>
                  <VoicePill n={n} x={x} y={y} w={w} h={h} />
                  {n.body ? <Callout n={n} x={x} y={y} dy={24} w={w} h={h} more={more} onOpen={onOpen} /> : more > 0 && <Count n={more + 1} style={[styles.atSpot, { left: (x / 100) * w + 4, top: (y / 100) * h - 30 }]} />}
                </>
              ) : n.image_path ? (
                <>
                  <PictureCard n={n} x={x} y={y} w={w} h={h} />
                  {more > 0 && <Count n={more + 1} style={[styles.atSpot, { left: (x / 100) * w + 34, top: (y / 100) * h - 72 }]} />}
                </>
              ) : n.kind === 'draw' ? (
                <>
                  {!hasDrawing && <View pointerEvents="none" style={[styles.ring, { left: (x / 100) * w - 46, top: (y / 100) * h - 31 }]} />}
                  <Callout n={n} x={x} y={y} dy={38} w={w} h={h} more={more} onOpen={onOpen} />
                </>
              ) : (
                <>
                  <View pointerEvents="none" style={[styles.dot, { left: (x / 100) * w - 6, top: (y / 100) * h - 6 }]} />
                  <Callout n={n} x={x} y={y} dy={0} w={w} h={h} more={more} onOpen={onOpen} />
                </>
              )}
            </Animated.View>
          );
        })}
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  dot: { position: 'absolute', width: 12, height: 12, borderRadius: 6, backgroundColor: Color.violet, borderWidth: 2, borderColor: Color.white },
  ring: { position: 'absolute', width: 92, height: 62, borderRadius: 46, borderWidth: 2.5, borderColor: Color.violet, transform: [{ rotate: '-8deg' }] },
  callWrap: { position: 'absolute', maxWidth: 150 },
  ghost: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: 12, backgroundColor: 'rgba(18,18,20,0.5)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)' },
  count: { minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 6, backgroundColor: Color.violet, borderWidth: 2, borderColor: Color.black, alignItems: 'center', justifyContent: 'center' },
  countText: { fontFamily: Font.mono, fontSize: 13, lineHeight: 16, color: Color.white },
  atSpot: { position: 'absolute' },
  call: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
    maxWidth: 150,
    paddingVertical: 6,
    paddingLeft: 6,
    paddingRight: 10,
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: 'rgba(18,18,20,0.58)',
  },
  callTime: { fontFamily: Font.mono, fontSize: 12, lineHeight: 15, color: Color.text2 },
  callText: { fontFamily: Font.medium, fontSize: 13, lineHeight: 17, color: Color.white },
  voice: {
    position: 'absolute',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 5,
    paddingLeft: 5,
    paddingRight: 12,
    borderRadius: 999,
    overflow: 'hidden',
    backgroundColor: 'rgba(18,18,20,0.58)',
  },
  pl: { width: 28, height: 28, borderRadius: 14, backgroundColor: Color.violet, alignItems: 'center', justifyContent: 'center' },
  wave: { flexDirection: 'row', alignItems: 'center', gap: 2, height: 18 },
  waveBar: { width: 2.5, borderRadius: 2, backgroundColor: Color.white, opacity: 0.85 },
  mono: { fontFamily: Font.mono, fontSize: 12, lineHeight: 15, color: Color.text2 },
  img: {
    position: 'absolute',
    width: 86,
    borderRadius: 10,
    overflow: 'hidden',
    backgroundColor: '#111',
    borderWidth: 2,
    borderColor: Color.white,
    transform: [{ rotate: '3deg' }],
  },
  imgPic: { width: '100%', height: 104 },
  imgText: { paddingVertical: 5, paddingHorizontal: 7, fontFamily: Font.medium, fontSize: 12, lineHeight: 15, color: Color.white },
}));
