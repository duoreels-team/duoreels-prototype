/**
 * Editor view · Project (prototype V['ed-project'] + edDraw / edNotesSheet / edUploadSheet /
 * uploadV4 / simApprove). Your notes, seen by the editor: tick them, reply, then upload
 * the next version from the photo library (striped progress) or send a link.
 */
import { type ImageSource } from 'expo-image';
import * as Haptics from 'expo-haptics';
import * as ImagePicker from 'expo-image-picker';
import { router, useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as VideoThumbnails from 'expo-video-thumbnails';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Modal, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import Animated, { FadeIn, FadeOut, interpolateColor, LayoutAnimationConfig, LinearTransition, useAnimatedStyle, useSharedValue, withSequence, withSpring, withTiming, ZoomIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Avatar, BigButton, Chip, IconButton } from '@/components/brand/bits';
import { Icon, type IconName } from '@/components/brand/icons';
import { WaitingToSend } from '@/components/brand/error-state';
import { UploadBar } from '@/components/brand/upload-bar';
import { DButton, DecisionBar } from '@/components/review/bars';
import { FocusRow, NoteReplies, ReplySheet as NoteReplySheet } from '@/components/review/note-sheets';
import { FrameNotes } from '@/components/review/frame-notes';
import { DrawingOverlay } from '@/components/review/draw-layer';
import { Image } from 'expo-image';
import { useSignedUrl } from '@/lib/storage';
import { VersionsSheet } from '@/components/review/project-sheets';
import { BriefSheet, FootageSheet } from '@/components/project/files';
import { EdTodo } from '@/components/editor/ed-todo';
import { EdMoreSheet, useCreatorName } from '@/components/editor/ed-sheets';
import { sendDm } from '@/lib/dms';
import { newId } from '@/lib/offline-queue';
import { creatorKey, isDemoMe, myId } from '@/lib/people';
import { SaveNotesButton, SaveNotesSheet } from '@/components/review/save-notes-sheet';
import { PhoneSheet, WebSheet } from '@/components/editor/web-sheet';
import { Stage, type Clock } from '@/components/review/stage';
import { Strip } from '@/components/review/strip';
import { Color, Font, themed } from '@/constants/brand';
import { useIsDemo } from '@/lib/account';
import { saveFileToPhotos, SaveError } from '@/lib/download';
import { humanError, isNetworkError } from '@/lib/errors';
import { isOffline, onBackOnline } from '@/lib/net';
import { useSaveFailed } from '@/lib/save-feedback';
import { approve, simUpload, type VersionMedia } from '@/lib/flow';
import { usd } from '@/lib/me';
import { SMALLER_VIDEO } from '@/lib/project-files';
import { dotDate, editorName, weekday, type Project } from '@/lib/projects';
import { centsUsd, statusLabel, useProjectPayment } from '@/lib/payments';
import { addDays, fmt, money, shortDate, showsAt, versionPicture, versionVideoUrl, type Note, type Version } from '@/lib/review';
import { currentVersion, loadReview, setNoteDone, updateNotes, useReviewData, versionNumber, useWatchReview } from '@/lib/review-store';
import { normaliseLink } from '@/components/review/attachments';
import { ProjectMissing } from '@/components/brand/project-missing';
import { MAX_UPLOAD_BYTES, safeFileName, tooBigLine, uploadWithProgress, UploadError, type UploadTask } from '@/lib/storage';
import { supabase } from '@/lib/supabase';
import { useOverlay } from '@/providers/overlay-provider';
import { useProject, useProjects } from '@/providers/projects-provider';

function useMedia(v: Version | null) {
  const [picture, setPicture] = useState<ImageSource | null>(null);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    if (!v) return;
    versionPicture(v).then((x) => live && setPicture(x));
    versionVideoUrl(v).then((x) => live && setVideoUrl(x));
    return () => {
      live = false;
    };
  }, [v]);
  return { picture: v ? picture : null, videoUrl: v ? videoUrl : null };
}

/** A saved drawing (PNG in Storage) over the frame it was drawn on. */
function DrawingImage({ path }: { path: string }) {
  const url = useSignedUrl(path);
  return url ? <Image source={{ uri: url }} style={StyleSheet.absoluteFill} contentFit="fill" pointerEvents="none" /> : null;
}

/* ---------- the creator's notes (edNotesSheet) ---------- */

/** How long a just-ticked note stays where it is before it moves to its new group. */
const TICK_HOLD_MS = 650;

function EdNotesSheet({ projectId, me, onUpload, focusId, onSeekNote }: { projectId: string; me: string; onUpload: () => void; focusId?: string | null; onSeekNote?: (n: Note) => void }) {
  const p = useProject(projectId);
  const data = useReviewData(projectId);
  const [doneOpen, setDoneOpen] = useState(() => !!focusId && !!data.notes.find((n) => n.id === focusId)?.done);
  // Notes just ticked or unticked stay in their old group for a moment (id → done before the tap).
  const [held, setHeld] = useState<Record<string, boolean>>({});
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  useEffect(() => {
    const t = timers.current;
    return () => t.forEach(clearTimeout);
  }, []);
  const { openSheet, toast } = useOverlay();
  if (!p) return <ProjectMissing />;
  const v = p.current_version;
  const ed = p.editor_keys[0] ?? 'L';
  const notes = data.notes.filter((n) => n.by_key === 'M' && n.status === 'sent' && n.kind !== 'pin');
  const open = notes.filter((n) => !n.done);
  const done = notes.filter((n) => n.done);
  // Which group a row sits in: its saved `done`, unless it was ticked a moment ago.
  const inOpen = (n: Note) => (n.id in held ? !held[n.id] : !n.done);
  const openRows = notes.filter(inOpen);
  const doneRows = notes.filter((n) => !inOpen(n));
  const waiting = p.turn === 'me';
  const cur = currentVersion(data);

  const hold = (id: string, was: boolean) => {
    setHeld((h) => (id in h ? h : { ...h, [id]: was }));
    const t = timers.current.get(id);
    if (t) clearTimeout(t);
    timers.current.set(
      id,
      setTimeout(() => {
        timers.current.delete(id);
        setHeld(({ [id]: _gone, ...rest }) => rest);
      }, TICK_HOLD_MS),
    );
  };
  const tick = (ids: string[], on: boolean) => {
    if (Platform.OS !== 'web') Haptics.selectionAsync().catch(() => {});
    ids.forEach((i) => {
      const n = notes.find((x) => x.id === i);
      if (!n || n.done === on) return;
      hold(i, n.done);
      if (on) setDoneOpen(true);
      const extra: Partial<Note> = on && !n.reply_text ? { reply_text: `Fixed in v${v + 1}.`, reply_by_key: n.reply_by_key ?? ed } : {};
      setNoteDone(projectId, i, on, extra).then((ok) => {
        if (!ok) toast('Couldn’t save that · try again', undefined, false);
      });
    });
  };

  const row = (n: Note) => (
    <EdNoteRow key={n.id} projectId={projectId} n={n} nv={versionNumber(data, n.version_id)} v={v} me={me} ck={p ? creatorKey(p) : 'M'} ed={ed} focused={n.id === focusId} onTick={() => tick([n.id], !n.done)} onSeek={onSeekNote}
      onReply={() =>
        openSheet(
          <NoteReplySheet
            projectId={projectId}
            note={n}
            whoKey={creatorKey(p)}
            whoName={me}
            onDone={() => openSheet(<EdNotesSheet {...{ projectId, me, onUpload, onSeekNote }} focusId={n.id} />)}
          />,
        )
      }
    />
  );

  return (
    <View>
      <View style={styles.nhead}>
        <Text style={styles.nheadTitle}>{me}’s notes</Text>
        <SaveNotesButton
          onPress={() =>
            openSheet(
              <SaveNotesSheet
                title={`${p.name} · v${v}`}
                projectName={p.name}
                rows={[...open, ...done].map((n) => ({ note: n, who: me, version: data.versions.find((x) => x.id === n.version_id) ?? null }))}
              />,
            )
          }
        />
        <Text style={styles.meta}>
          {done.length} of {notes.length} fixed
        </Text>
      </View>
      {cur && (
        <EdTodo
          projectId={projectId}
          versionId={cur.id}
          notes={notes.filter((n) => n.version_id === cur.id || !n.done)}
          all={notes}
          onTick={tick}
          onSeek={(nid) => {
            const n = notes.find((x) => x.id === nid);
            if (n) onSeekNote?.(n);
          }}
        />
      )}
      {/* One flat keyed list, so a ticked row slides to its new group instead of being remade. */}
      <LayoutAnimationConfig skipEntering>
        <View>
          {[
            ...openRows.map(row),
            ...(openRows.length
              ? []
              : [
                  <Animated.View key="empty" layout={LinearTransition.duration(300)} entering={FadeIn.duration(220)} exiting={FadeOut.duration(150)}>
                    <Text style={styles.empty}>All fixed.</Text>
                  </Animated.View>,
                ]),
            ...(doneRows.length
              ? [
                  <Animated.View key="fixed-head" layout={LinearTransition.duration(300)} entering={FadeIn.duration(220)} exiting={FadeOut.duration(150)}>
                    <Pressable accessibilityRole="button" onPress={() => setDoneOpen((o) => !o)} style={styles.ndone}>
                      <Text style={styles.ndoneText}>Fixed · {doneRows.length}</Text>
                      <View style={{ transform: [{ rotate: doneOpen ? '180deg' : '0deg' }] }}>
                        <Icon name="down" size={16} color={Color.text2} />
                      </View>
                    </Pressable>
                  </Animated.View>,
                  ...(doneOpen ? doneRows.map(row) : []),
                ]
              : []),
          ]}
        </View>
      </LayoutAnimationConfig>
      {!waiting && p.status !== 'done' && (
        <Animated.View layout={LinearTransition.duration(300)}>
          <BigButton label={`Upload v${v + 1}${open.length ? ` · ${open.length} open` : ''}`} onPress={onUpload} style={{ marginTop: 16 }} />
        </Animated.View>
      )}
    </View>
  );
}

/** One of the creator's notes in the editor's list. Ticked: dimmed to 35% (prototype .nrow.n2.done). */
function EdNoteRow({ projectId, n, nv, v, me, ck, ed, focused, onTick, onSeek, onReply }: { projectId: string; n: Note; nv: number; v: number; me: string; ck: string; ed: string; focused: boolean; onTick: () => void; onSeek?: (n: Note) => void; onReply: () => void }) {
  const dim = useSharedValue(n.done ? 1 : 0);
  useEffect(() => {
    dim.set(withTiming(n.done ? 1 : 0, { duration: 220 }));
  }, [n.done, dim]);
  const fade = useAnimatedStyle(() => ({ opacity: 1 - dim.get() * 0.65 }));
  return (
    <Animated.View layout={LinearTransition.duration(300)} entering={FadeIn.duration(220)} exiting={FadeOut.duration(180)}>
      <FocusRow on={focused}>
        <View style={styles.nrow}>
          <Animated.View style={[styles.flex, fade]}>
            <Pressable accessibilityRole="button" accessibilityLabel={`Go to ${fmt(n.time_seconds)}`} disabled={!onSeek} onPress={() => onSeek?.(n)}>
              <View style={styles.nwho}>
                <Avatar k={ck} size={20} />
                <Text style={styles.nwhoName}>{me}</Text>
                <Text style={styles.ntime}>{fmt(n.time_seconds)}</Text>
                {nv < v && !n.done && <Text style={styles.nfrom}>FROM V{nv} · OPEN</Text>}
              </View>
              {n.body ? <Text style={styles.ntxt}>{n.body}</Text> : null}
              {n.reply_text && (
                <View style={styles.nrep}>
                  <Avatar k={n.reply_by_key ?? ed} size={18} />
                  <Text style={styles.nrepText}>{n.reply_text}</Text>
                </View>
              )}
            </Pressable>
            {/* Replies (027), then Reply — same look as the creator's list. */}
            <NoteReplies projectId={projectId} noteId={n.id} />
            <Pressable accessibilityRole="button" onPress={onReply} hitSlop={8}>
              <Text style={styles.nreply}>Reply</Text>
            </Pressable>
          </Animated.View>
          <TickCircle on={n.done} onPress={onTick} />
        </View>
      </FocusRow>
    </Animated.View>
  );
}

/** Empty circle → filled #3A3A40 circle with a white check (.nrow.n2 .circ.on), with a small pop. And back. */
function TickCircle({ on, onPress }: { on: boolean; onPress: () => void }) {
  const accent = '#3A3A40';
  const clear = `${accent}00`;
  const ring = Color.meta;
  const t = useSharedValue(on ? 1 : 0);
  const scale = useSharedValue(1);
  const was = useRef(on);
  useEffect(() => {
    if (was.current === on) return;
    was.current = on;
    t.set(withTiming(on ? 1 : 0, { duration: 180 }));
    scale.set(withSequence(withTiming(on ? 1.2 : 0.9, { duration: 110 }), withSpring(1, { damping: 12, stiffness: 320 })));
  }, [on, t, scale]);
  const circ = useAnimatedStyle(() => ({
    transform: [{ scale: scale.get() }],
    backgroundColor: interpolateColor(t.get(), [0, 1], [clear, accent]),
    borderColor: interpolateColor(t.get(), [0, 1], [ring, accent]),
  }));
  const check = useAnimatedStyle(() => ({ opacity: t.get(), transform: [{ scale: 0.4 + 0.6 * t.get() }] }));
  return (
    <Pressable accessibilityRole="checkbox" accessibilityLabel={on ? 'Reopen' : 'Mark fixed'} accessibilityState={{ checked: on }} onPress={onPress} hitSlop={8}>
      <Animated.View style={[styles.circ, circ]}>
        <Animated.View style={check}>
          <Icon name="check" size={16} strokeWidth={2.4} color={Color.white} />
        </Animated.View>
      </Animated.View>
    </Pressable>
  );
}

/* ---------- Upload vN (edUploadSheet) ---------- */

function EdUploadSheet({ project, me, open, onPick, onLink }: { project: Project; me: string; open: number; onPick: () => void; onLink: (url: string) => void }) {
  const [linkOpen, setLinkOpen] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [bad, setBad] = useState(false);
  const v = project.current_version + 1;
  return (
    <View>
      <Text style={styles.t20}>Upload v{v}</Text>
      <Text style={[styles.meta, { marginBottom: 14 }]}>
        {project.name} · version {v} of {Math.max(project.rounds, v)} · {me} gets it right away
      </Text>
      <Pressable accessibilityRole="button" onPress={onPick} style={({ pressed }) => [styles.drop, pressed && { backgroundColor: Color.surface }]}>
        <Icon name="upload" size={28} strokeWidth={1.6} />
        <Text style={[styles.rowTitle, { fontSize: 16 }]}>Choose from your phone</Text>
        <Text style={styles.meta}>Photos · .mov .mp4</Text>
      </Pressable>
      <Text style={styles.lbl}>OR PASTE A LINK</Text>
      <View style={styles.chips}>
        {['Google Drive', 'Dropbox', 'iCloud Drive', 'WeTransfer', 'Frame.io', 'Any link'].map((n) => (
          <Chip key={n} icon="link" iconSize={14} label={n} height={34} on={linkOpen === n} onPress={() => setLinkOpen(n)} />
        ))}
      </View>
      {linkOpen && (
        <View style={[styles.linkRow, bad && { borderColor: Color.white }]}>
          <TextInput
            autoFocus
            value={text}
            onChangeText={(t) => {
              setText(t);
              setBad(false);
            }}
            placeholder={`Paste the ${linkOpen === 'Any link' ? '' : `${linkOpen} `}link to v${v}`}
            placeholderTextColor={Color.meta}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            selectionColor={Color.violet}
            keyboardAppearance="dark"
            style={styles.linkInput}
          />
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              const url = normaliseLink(text);
              if (!url) {
                setBad(true);
                return;
              }
              onLink(url);
            }}
            hitSlop={6}
            style={{ paddingHorizontal: 12, height: 36, justifyContent: 'center' }}>
            <Text style={[styles.lab, { color: Color.violet }]}>Send</Text>
          </Pressable>
        </View>
      )}
      {open > 0 && (
        <View style={styles.hint}>
          <Icon name="spark" size={14} color={Color.violet} />
          <Text style={[styles.meta, styles.flex]}>
            {open} of {me}’s notes aren’t ticked yet. They’ll be marked fixed when you send.
          </Text>
        </View>
      )}
    </View>
  );
}

/* ---------- the uploading overlay (uploadV4) ---------- */

type Pending = { uri: string; name: string; mime: string; seconds: number; size: number | null };

function UploadOverlay({ project, file, me, changes, onCancel, onSent }: { project: Project; file: Pending; me: string; changes: string; onCancel: () => void; onSent: () => void }) {
  const { toast } = useOverlay();
  const [pct, setPct] = useState(0);
  const [path, setPath] = useState<string | null>(null);
  const [thumb, setThumb] = useState<string | null>(null);
  const [text, setText] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  // One path for every try, so a retry after a dropped connection can't upload it twice.
  const [target] = useState(() => `${project.id}/versions/${Date.now()}-${safeFileName(file.name)}`);
  const start = useCallback(() => uploadWithProgress({ path: target, uri: file.uri, name: file.name, mimeType: file.mime, onProgress: setPct }), [target, file.uri, file.name, file.mime]);
  // Offline: wait (the card says so) and start by itself when the phone is back.
  const [task, setTask] = useState<UploadTask | null>(() => (isOffline() ? null : start()));
  const waiting = !task;
  const v = project.current_version + 1;

  useEffect(() => {
    if (task) return;
    return onBackOnline(() => {
      setPct(0);
      setTask(start());
    });
  }, [task, start]);

  useEffect(() => {
    if (!task) return;
    let live = true;
    task.done
      .catch((e: UploadError) => {
        // Already up from the try before the connection dropped.
        if (/already exists|duplicate/i.test(e.message)) return target;
        throw e;
      })
      .then(async (p) => {
        if (!live) return;
        setPath(p);
        try {
          const t = await VideoThumbnails.getThumbnailAsync(file.uri, { time: 0, quality: 0.6 });
          const tp = `${project.id}/thumbs/${Date.now()}.jpg`;
          await uploadWithProgress({ path: tp, uri: t.uri, name: 'thumb.jpg', mimeType: 'image/jpeg' }).done;
          if (live) setThumb(tp);
        } catch {
          // no thumbnail; the version still works
        }
      })
      .catch((e: UploadError) => {
        if (!live || e.message === 'Cancelled') return;
        console.warn('[version] upload failed', e.message);
        // The connection dropped: keep the card open and carry on when it's back.
        if (isOffline() || isNetworkError(e)) {
          setTask(null);
          return;
        }
        toast(e.tooBig ? e.message : humanError(e, 'Couldn’t upload · try again'), undefined, false);
        onCancel();
      });
    return () => {
      live = false;
    };
  }, [task, target, file.uri, project.id, onCancel, toast]);

  useEffect(() => {
    const t = setTimeout(() => setText(changes), 1500);
    return () => clearTimeout(t);
  }, [changes]);

  async function send() {
    if (!path) return;
    setSending(true);
    const media: VersionMedia = { video_path: path, thumb_path: thumb, media_kind: 'video', duration_seconds: file.seconds || project.duration_seconds || 30 };
    const res = await simUpload(project, media, text ?? '');
    setSending(false);
    if (res.error) {
      toast(res.error);
      return;
    }
    onSent();
  }

  return (
    <Modal visible transparent animationType="fade" onRequestClose={() => {}}>
      <View style={styles.overlay}>
        <Animated.View entering={ZoomIn.duration(400)} style={styles.ocard}>
          <Text style={styles.upnum}>{pct}%</Text>
          <UploadBar percent={pct} uploading={pct < 100 && !waiting} />
          <Text style={[styles.rowTitle, { fontSize: 16, textAlign: 'center', marginTop: 6 }]}>{waiting ? `v${v} waiting to send` : pct < 100 ? `Uploading v${v}` : `v${v} is up`}</Text>
          {waiting && (
            <View style={{ alignSelf: 'center' }}>
              <WaitingToSend />
            </View>
          )}
          <Text style={[styles.mono, { textAlign: 'center' }]} numberOfLines={1}>
            {file.name} · {fmt(file.seconds)}
            {file.size ? ` · ${Math.max(1, Math.round(file.size / 1e6))} MB` : ''}
          </Text>
          <View style={styles.wcHead}>
            <Text style={[styles.lbl, { marginTop: 0, marginBottom: 0 }]}>WHAT CHANGED</Text>
            <Chip height={26}>
              <Icon name="spark" size={12} color={Color.violet} />
              <Text style={styles.draftText}>Draft</Text>
            </Chip>
          </View>
          {text === null ? (
            <Text style={[styles.wc, { color: Color.meta }]}>Writing from your ticked notes…</Text>
          ) : (
            <TextInput value={text} onChangeText={setText} multiline placeholder={`Tell ${me} what changed`} placeholderTextColor={Color.meta} selectionColor={Color.violet} keyboardAppearance="dark" style={styles.wc} />
          )}
          <BigButton label={`Send to ${me}`} disabled={!path} loading={sending} onPress={send} />
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              task?.cancel();
              onCancel();
            }}
            hitSlop={10}>
            <Text style={[styles.meta, { color: Color.white, textAlign: 'center' }]}>Cancel upload</Text>
          </Pressable>
        </Animated.View>
      </View>
    </Modal>
  );
}

/* ---------- the screen ---------- */

export default function EditorProject() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const p = useProject(id);
  const data = useReviewData(id);
  const { refreshProject } = useProjects();
  const { openSheet, closeSheet, toast, banner } = useOverlay();
  const isDemo = useIsDemo();
  const { payment } = useProjectPayment(id);
  const saveFailed = useSaveFailed();
  // Versions › an older one: the same screen, read-only, with the notes from that round.
  const [viewNum, setViewNum] = useState<number | null>(null);
  const latest = currentVersion(data);
  const cur = (viewNum ? data.versions.find((x) => x.number === viewNum) : null) ?? latest;
  const old = !!cur && !!latest && cur.id !== latest.id;
  const { picture, videoUrl } = useMedia(cur);
  const [t, setT] = useState(3);
  const [clock, setClock] = useState<Clock>({ playing: false, seekNonce: 0, seekTo: 3 });
  const [pending, setPending] = useState<Pending | null>(null);
  // The creator: their real name and photo, never mine (020). The demo account plays both sides.
  const me = useCreatorName(id);
  const ck = p ? creatorKey(p) : 'M';

  useEffect(() => {
    loadReview(id);
  }, [id]);
  useWatchReview(id);
  // A new version arrives: back to the latest.
  // eslint-disable-next-line react-hooks/set-state-in-effect -- reset per version
  useEffect(() => setViewNum(null), [latest?.id]);

  const notes = useMemo(() => data.notes.filter((n) => n.by_key === 'M' && n.status === 'sent' && n.kind !== 'pin'), [data.notes]);
  const open = notes.filter((n) => !n.done);
  const pins = useMemo(
    () => (cur ? notes.filter((n) => n.version_id === cur.id || (!old && !n.done)).map((n) => ({ id: n.id, t: n.time_seconds, by: 'M' })) : []),
    [notes, cur, old],
  );
  // The creator's notes at this moment, drawn on the picture while paused (same as their screen).
  const frameNotes = useMemo(() => (cur ? notes.filter((n) => (n.version_id === cur.id || (!old && !n.done)) && showsAt(n, t)) : []), [notes, cur, old, t]);
  const drawingHere = useMemo(() => (cur ? (notes.find((n) => n.version_id === cur.id && (n.drawing_path || n.drawing_svg) && showsAt(n, t)) ?? null) : null), [notes, cur, t]);
  const [activePin, setActivePin] = useState<string | null>(null);
  const pinTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onTime = useCallback((x: number) => setT(x), []);
  const onEnd = useCallback(() => setClock((c) => ({ ...c, playing: false })), []);

  if (!p) return <ProjectMissing />;

  const v = p.current_version;
  const dur = Math.max(1, Number(cur?.duration_seconds) || p.duration_seconds || 30);
  const waiting = p.turn === 'me' && p.status !== 'done';
  const m = money(p);
  const ed = p.editor_keys[0] ?? 'L';

  const seek = (x: number) => {
    setT(x);
    setClock((c) => ({ playing: false, seekTo: x, seekNonce: c.seekNonce + 1 }));
  };

  /* tap a pin → that note (same as the creator's review screen) */
  const lightPin = (noteId: string) => {
    setActivePin(noteId);
    if (pinTimer.current) clearTimeout(pinTimer.current);
    pinTimer.current = setTimeout(() => setActivePin(null), 1500);
  };
  const openNotes = (focusId: string | null = null) =>
    openSheet(
      <EdNotesSheet
        projectId={id}
        me={me}
        focusId={focusId}
        onSeekNote={(n) => {
          closeSheet();
          seek(n.time_seconds);
          lightPin(n.id);
        }}
        onUpload={() => {
          closeSheet();
          setTimeout(upload, 420);
        }}
      />,
    );
  // Tap a pin: stop on that second and show the note on the picture. Tap its words to open it in NOTES.
  const jumpToNote = (noteId: string) => {
    const n = notes.find((x) => x.id === noteId);
    if (!n) return;
    seek(n.time_seconds);
    lightPin(n.id);
  };
  const onPin = (ids: string[]) => {
    const list = ids.map((x) => notes.find((n) => n.id === x)).filter((n): n is Note => !!n);
    if (list.length) jumpToNote(list.sort((a, b) => a.time_seconds - b.time_seconds)[0].id);
  };

  async function pickVideo() {
    closeSheet();
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['videos'], quality: 1, videoExportPreset: SMALLER_VIDEO });
    if (r.canceled || !r.assets[0]) return;
    const a = r.assets[0];
    if (a.fileSize && a.fileSize > MAX_UPLOAD_BYTES) {
      toast(tooBigLine(a.fileSize));
      return;
    }
    setPending({ uri: a.uri, name: a.fileName ?? `${p!.name.toLowerCase().replace(/[^a-z]+/g, '_')}_v${v + 1}.mov`, mime: a.mimeType ?? 'video/quicktime', seconds: a.duration ? a.duration / 1000 : 0, size: a.fileSize ?? null });
  }

  async function sendLink(url: string) {
    closeSheet();
    const isVideo = /\.(mp4|mov|m4v)(\?|$)/i.test(url);
    const media: VersionMedia = { video_path: url, thumb_path: p!.cover_image ?? null, media_kind: isVideo ? 'video' : 'image', duration_seconds: p!.duration_seconds || 30 };
    const res = await simUpload(p!, media, `Link: ${url}`);
    if (res.error) {
      toast(res.error);
      return;
    }
    await afterSent(res.v ?? v + 1);
  }

  async function afterSent(nv: number) {
    // Everything still open counts as fixed when you send.
    if (open.length) await updateNotes(id, open.map((n) => n.id), { done: true, reply_text: `Fixed in v${nv}.`, reply_by_key: ed });
    await Promise.all([refreshProject(id), loadReview(id)]);
    toast(`v${nv} sent to ${me}. We’ll tell you when ${me} replies.`);
  }

  const changes = (() => {
    const ticked = notes.filter((n) => n.done && n.body).map((n) => n.body.replace(/[.!?]+$/, ''));
    const all = [...ticked, ...open.filter((n) => n.body).map((n) => n.body.replace(/[.!?]+$/, ''))];
    return all.length ? `${all.slice(0, 4).join('; ')}.` : '';
  })();

  const versionsSheet = () =>
    openSheet(
      <VersionsSheet
        projectId={id}
        viewing={cur?.number}
        onOpen={(num) => {
          closeSheet();
          setViewNum(num === v ? null : num);
        }}
      />,
    );

  const upload = () => openSheet(<EdUploadSheet project={p} me={me} open={open.length} onPick={pickVideo} onLink={sendLink} />);

  async function saveFootage() {
    const { data: clips } = await supabase.from('footage').select('title, file_path').eq('project_id', id).eq('kind', 'clip').not('file_path', 'is', null);
    const list = (clips as { title: string | null; file_path: string }[]) ?? [];
    if (!list.length) {
      toast(p!.is_sample ? 'Sample project · no real clips to save' : 'No clips to save · the footage came as a link', undefined, false);
      return;
    }
    let ok = 0;
    let lastError: unknown = null;
    for (let i = 0; i < list.length; i++) {
      toast(`Saving ${i + 1} of ${list.length}…`, undefined, false, 60000);
      try {
        await saveFileToPhotos(list[i].file_path, list[i].title ?? `clip_${i + 1}.mov`);
        ok += 1;
      } catch (e) {
        lastError = e;
        if (e instanceof SaveError && ['permission', 'web', 'storage'].includes(e.code)) break;
      }
    }
    if (!ok && lastError) saveFailed(lastError);
    else toast(ok === list.length ? `Saved ${ok} clip${ok === 1 ? '' : 's'} to Photos` : `Saved ${ok} of ${list.length} clips to Photos`);
  }

  // Same Footage / Brief and references sections as the creator's project details.
  const footageSheet = () => openSheet(<FootageSheet projectId={id} />);
  const briefSheet = () => openSheet(<BriefSheet projectId={id} readOnly />);

  function replySheet() {
    openSheet(<ReplySheet me={me} ck={ck} onSend={async (txt) => {
      closeSheet();
      // A real account: a real message in your chat with the creator (Messages, 018).
      if (!isDemoMe() && p && p.owner_id !== myId()) {
        const { error } = await sendDm(p.owner_id, txt, newId());
        if (error) return toast('Couldn’t send · check your connection and try again', undefined, false);
        return toast(`Sent to ${me} · in Messages`);
      }
      await supabase.from('messages').insert({ editor_key: ed, from_me: false, body: txt });
      await supabase.from('activity').insert({ project_id: id, by_key: ed, title: `${editorName(p!)} sent a message`, body: txt, action: 'thread', unread: true });
      toast(`Sent to ${me}`);
    }} />);
  }

  async function demoApprove() {
    const res = await approve(p!);
    if (res.error) {
      toast(res.error);
      return;
    }
    await refreshProject(id);
    banner(
      <>
        <Avatar k={ck} size={36} />
        <View style={styles.flex}>
          <Text style={styles.rowTitle}>
            {me} approved v{v}
          </Text>
          <Text style={styles.meta}>
            {m.free ? `It's final · ${p!.name}` : `${usd(m.onApproval)} is on its way to you · ${p!.name}`}
          </Text>
        </View>
      </>,
      () => {},
    );
    if (!m.free) setTimeout(() => toast(`Paid ${usd(m.onApproval)} · arrives ${shortDate(addDays(null, 2))}`), 900);
  }

  // The bar above the tools is only there when there's something for you to do (or you're
  // looking at an old version and need the way back). Waiting and done are in the title line.
  let decide: React.ReactNode = null;
  if (old && cur) {
    const nOld = notes.filter((n) => n.version_id === cur.id).length;
    decide = (
      <DecisionBar icon="lock" title={`v${cur.number} · read only`} sub={`${nOld} note${nOld === 1 ? '' : 's'} from that round · tap a pin to see one`}>
        <DButton label={`Back to v${v}`} tone="control" onPress={() => setViewNum(null)} />
      </DecisionBar>
    );
  } else if (p.status === 'done') decide = null;
  else if (waiting)
    decide = isDemo ? (
      <DecisionBar who={ck} title={`Demo · ${me} is reviewing`} sub={m.free ? 'Pretend they approve' : `${usd(m.now)} earned so far`}>
        <DButton label="Demo: approve" tone="control" icon="bolt" onPress={demoApprove} />
      </DecisionBar>
    ) : null;
  else
    decide = (
      <DecisionBar who={ck} title={`${notes.length} notes · ${notes.length - open.length} fixed`} sub={open.length ? `${open.length} open · v${v + 1} due ${weekday(p.due_date)}` : `All fixed · ready for v${v + 1}`}>
        <DButton label={`Upload v${v + 1}`} onPress={upload} />
      </DecisionBar>
    );

  const tools: [IconName, string, () => void, boolean][] = [
    ['upload', 'Upload', upload, waiting || p.status === 'done' || old],
    ['footage', 'Footage', footageSheet, false],
    ['list', 'Brief', briefSheet, false],
    // The whole chat with the creator (history too); the demo account keeps its one-line reply.
    ['chat', 'Message', () => (isDemoMe() || p.owner_id === myId() ? replySheet() : router.push(`/thread/${creatorKey(p)}`)), false],
  ];

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <StatusBar style="light" />
      <View style={styles.topbar}>
        <IconButton name="back" label="Back" onPress={() => router.back()} />
        <View style={styles.flex}>
          <Text style={styles.ttTitle} numberOfLines={1}>
            {p.name}
          </Text>
          <View style={styles.ttSub}>
            <Avatar k={ck} size={14} />
            <Text style={styles.ttSubText} numberOfLines={1}>
              {p.status === 'done' ? `Done · v${v} is final` : waiting ? `v${v} sent · ${me} is reviewing` : `v${v + 1} · due ${dotDate(p.due_date)}`}
            </Text>
          </View>
        </View>
        {Platform.OS === 'web' ? (
          <IconButton name="phone" size={22} label="Open on your iPhone" onPress={() => openSheet(<PhoneSheet />)} />
        ) : (
          <IconButton name="laptop" size={22} label="Open on a computer" onPress={() => openSheet(<WebSheet project={p} />)} />
        )}
        <IconButton name="dl" size={22} label="Download footage" onPress={saveFootage} />
        <IconButton name="more" label="Project details" onPress={() => openSheet(<EdMoreSheet id={id} />)} />
      </View>

      <View style={styles.player}>
        <Stage kind={!v ? 'empty' : cur?.media_kind === 'video' && videoUrl ? 'video' : 'image'} videoUrl={videoUrl} picture={picture} duration={dur} clock={clock} onTime={onTime} onEnd={onEnd} editorName={editorName(p)}>
          {drawingHere?.drawing_path ? <DrawingImage path={drawingHere.drawing_path} /> : drawingHere?.drawing_svg ? <DrawingOverlay svg={drawingHere.drawing_svg} /> : null}
          {v > 0 && <Pressable accessibilityLabel="Play or pause" style={StyleSheet.absoluteFill} onPress={() => setClock((c) => ({ ...c, playing: !c.playing }))} />}
          {v > 0 && !clock.playing && frameNotes.length > 0 && <FrameNotes notes={frameNotes} hasDrawing={!!(drawingHere?.drawing_path || drawingHere?.drawing_svg)} onOpen={(n) => openNotes(n.id)} />}
          {v > 0 && !clock.playing && (
            <Pressable accessibilityRole="button" accessibilityLabel="Play" onPress={() => setClock((c) => ({ ...c, playing: true }))} style={styles.pbtn}>
              <Icon name="play" size={30} />
            </Pressable>
          )}
        </Stage>
      </View>

      <View style={styles.timerow}>
        <View style={styles.rowSide}>
          <Text style={styles.time}>
            {fmt(t)} / {fmt(dur)}
          </Text>
        </View>
        <IconButton name={clock.playing ? 'pause' : 'play'} label="Play" onPress={() => setClock((c) => ({ ...c, playing: !c.playing }))} />
        <View style={[styles.rowSide, styles.rowRight]}>
          <Pressable accessibilityRole="button" accessibilityLabel="Versions" disabled={!v} onPress={versionsSheet} style={({ pressed }) => [styles.vchip, pressed && { opacity: 0.7 }]}>
          <Text style={styles.lab}>v{cur?.number ?? Math.max(v, 1)}</Text>
          {v > 0 && <Icon name="down" size={14} />}
        </Pressable>
        {v > 1 && !old && <IconButton name="compare" size={20} label="Versions" onPress={versionsSheet} />}
        </View>
      </View>

      <Strip
        style={{ marginTop: 22, marginBottom: 8, marginHorizontal: 12 }}
        duration={dur}
        t={t}
        frames={v ? { picture, videoUrl } : 'empty'}
        pins={pins}
        onPin={onPin}
        activePin={activePin}
        ranges={[]}
        range={null}
        onSeek={seek}
        onRange={() => {}}
      />

      {decide}

      <View style={[styles.tools, { paddingBottom: Math.max(28, insets.bottom) }]}>
        {tools.map(([icon, label, onPress, disabled]) => (
          <Pressable key={label} accessibilityRole="button" accessibilityLabel={label} disabled={disabled} onPress={onPress} style={({ pressed }) => [styles.tl, pressed && { backgroundColor: Color.surface }, disabled && { opacity: 0.3 }]}>
            <Icon name={icon} size={24} strokeWidth={1.6} color="#DDDDDD" />
            <Text style={styles.tlText} numberOfLines={1}>
              {label}
            </Text>
          </Pressable>
        ))}
        <Pressable accessibilityRole="button" onPress={() => openNotes()} style={styles.notesbtn}>
          <Text style={styles.notesText}>NOTES</Text>
          <View style={[styles.badge, open.length === 0 && styles.badgeZero]}>
            <Text style={[styles.badgeText, open.length === 0 && styles.badgeZeroText]}>{open.length}</Text>
          </View>
        </Pressable>
      </View>

      {pending && (
        <UploadOverlay
          project={p}
          file={pending}
          me={me}
          changes={changes}
          onCancel={() => setPending(null)}
          onSent={() => {
            const nv = v + 1;
            setPending(null);
            afterSent(nv);
          }}
        />
      )}
    </View>
  );
}

function ReplySheet({ me, ck, onSend }: { me: string; ck: string; onSend: (text: string) => void }) {
  const [text, setText] = useState('');
  return (
    <View>
      <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center', marginTop: 4, marginBottom: 12 }}>
        <Avatar k={ck} size={26} />
        <Text style={styles.rowTitle}>Message {me}</Text>
      </View>
      <TextInput autoFocus value={text} onChangeText={setText} multiline placeholder="Ask about a note, or tell them what changed" placeholderTextColor={Color.meta} selectionColor={Color.violet} keyboardAppearance="dark" style={styles.area} />
      <BigButton label="Send" disabled={!text.trim()} onPress={() => onSend(text.trim())} style={{ marginTop: 12 }} />
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  screen: { flex: 1, backgroundColor: Color.black },
  flex: { flex: 1, minWidth: 0 },
  topbar: { height: 54, flexDirection: 'row', alignItems: 'center', gap: 6, paddingLeft: 6, paddingRight: 10 },
  ttTitle: { fontFamily: Font.semibold, fontSize: 17, lineHeight: 22, color: Color.white },
  ttSub: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 1 },
  ttSubText: { flex: 1, fontFamily: Font.regular, fontSize: 14, lineHeight: 18, color: Color.meta },
  player: { flex: 1, minHeight: 0, paddingVertical: 4, alignItems: 'center' },
  pbtn: { position: 'absolute', left: '50%', top: '50%', width: 56, height: 56, marginLeft: -28, marginTop: -28, borderRadius: 28, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center' },
  timerow: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingTop: 6, paddingLeft: 16, paddingRight: 12 },
  rowSide: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 6 },
  rowRight: { justifyContent: 'flex-end' },
  time: { width: 96, fontFamily: Font.mono, fontSize: 13, lineHeight: 18, color: Color.white },
  vchip: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 30, paddingHorizontal: 10, borderRadius: 8, backgroundColor: Color.control },
  tools: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingTop: 8, paddingLeft: 10, paddingRight: 16 },
  tl: { flex: 1, minWidth: 0, alignItems: 'center', gap: 6, paddingVertical: 6, borderRadius: 10 },
  tlText: { fontFamily: Font.medium, fontSize: 14, lineHeight: 18, color: '#DDDDDD' },
  notesbtn: { flexShrink: 0, marginLeft: 4, height: 44, minWidth: 96, paddingHorizontal: 16, borderRadius: 12, backgroundColor: Color.control, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  notesText: { fontFamily: Font.display, fontSize: 18, lineHeight: 23, paddingTop: 2, letterSpacing: 0.54, color: Color.white },
  badge: { minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 5, backgroundColor: Color.violet, alignItems: 'center', justifyContent: 'center' },
  badgeText: { fontFamily: Font.bold, fontSize: 14, lineHeight: 18, color: Color.black },
  badgeZero: { backgroundColor: '#3A3A42' },
  badgeZeroText: { color: Color.text2 },
  t20: { fontFamily: Font.bold, fontSize: 20, lineHeight: 24, color: Color.white, marginTop: 2, marginBottom: 4 },
  t15: { fontFamily: Font.regular, fontSize: 15, lineHeight: 22, color: Color.white },
  lab: { fontFamily: Font.semibold, fontSize: 14, lineHeight: 20, color: Color.white },
  meta: { fontFamily: Font.regular, fontSize: 14, lineHeight: 20, color: Color.meta },
  mono: { fontFamily: Font.mono, fontSize: 13, lineHeight: 18, color: Color.meta },
  lbl: { fontFamily: Font.semibold, fontSize: 14, lineHeight: 20, letterSpacing: 1.4, color: Color.meta, marginTop: 18, marginBottom: 8 },
  card: { borderRadius: 12, backgroundColor: Color.control, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 },
  rowTitle: { fontFamily: Font.semibold, fontSize: 15, lineHeight: 20, color: Color.white },
  nhead: { flexDirection: 'row', alignItems: 'center', marginTop: 2, marginBottom: 4 },
  nheadTitle: { fontFamily: Font.bold, fontSize: 22, lineHeight: 28, color: Color.white },
  nrow: { flexDirection: 'row', alignItems: 'flex-start', gap: 14, paddingVertical: 16, borderBottomWidth: 1, borderBottomColor: Color.control },
  nwho: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  nwhoName: { fontFamily: Font.semibold, fontSize: 16, lineHeight: 20, color: Color.white },
  ntime: { fontFamily: Font.mono, fontSize: 14, lineHeight: 18, color: Color.text2 },
  nfrom: { fontFamily: Font.bold, fontSize: 14, lineHeight: 18, color: Color.yellow },
  ntxt: { fontFamily: Font.regular, fontSize: 17, lineHeight: 24, color: Color.white, marginTop: 6 },
  nrep: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10, paddingLeft: 10, borderLeftWidth: 2, borderLeftColor: '#3A3A42' },
  nrepText: { flex: 1, fontFamily: Font.regular, fontSize: 15, lineHeight: 20, color: Color.text2 },
  // Same as the creator's Reply link (note-sheets.tsx nreply).
  nreply: { marginTop: 12, fontFamily: Font.medium, fontSize: 15, lineHeight: 20, color: Color.meta },
  circ: { width: 28, height: 28, borderRadius: 14, borderWidth: 1.5, borderColor: Color.meta, alignItems: 'center', justifyContent: 'center' },
  ndone: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 18 },
  ndoneText: { fontFamily: Font.medium, fontSize: 15, lineHeight: 20, color: Color.text2 },
  empty: { fontFamily: Font.regular, fontSize: 14, lineHeight: 20, color: Color.meta, textAlign: 'center', paddingVertical: 30 },
  drop: { alignItems: 'center', gap: 8, paddingVertical: 22, paddingHorizontal: 14, borderRadius: 12, borderWidth: 1.5, borderStyle: 'dashed', borderColor: '#3A3A42' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  linkRow: { flexDirection: 'row', alignItems: 'center', height: 48, marginTop: 12, paddingLeft: 14, paddingRight: 4, borderRadius: 12, backgroundColor: Color.control, borderWidth: 1.5, borderColor: 'transparent' },
  linkInput: { flex: 1, minWidth: 0, fontFamily: Font.regular, fontSize: 15, color: Color.white },
  hint: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 16 },
  overlay: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.55)' },
  ocard: { width: 310, padding: 24, borderRadius: 16, gap: 12, backgroundColor: 'rgba(28,28,30,0.96)' },
  draftText: { fontFamily: Font.semibold, fontSize: 14, lineHeight: 18, color: Color.violet },
  upnum: { fontFamily: Font.display, fontSize: 44, lineHeight: 48, paddingTop: 4, textAlign: 'center', color: Color.white },
  wcHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 6 },
  wc: { minHeight: 64, padding: 12, borderRadius: 8, backgroundColor: Color.surface, fontFamily: Font.regular, fontSize: 14, lineHeight: 20, color: Color.white, textAlignVertical: 'top' },
  area: { minHeight: 80, padding: 14, borderRadius: 12, backgroundColor: Color.control, fontFamily: Font.regular, fontSize: 15, lineHeight: 22, color: Color.white, textAlignVertical: 'top' },
}));
