/**
 * Review sheets for notes:
 *  • NoteSheet   — add or edit one note (prototype addNoteAt / saveNote / aiNote)
 *  • NotesSheet  — "To send" drafts and "All" notes (notesSheet: tick, reply, edit, delete, tidy, send)
 *  • ReplySheet  — reply to a note (replyNote / sendReply)
 */
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { Image, type ImageSource } from 'expo-image';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View, type HostInstance, type TextInputInstance } from 'react-native';
import Swipeable, { type SwipeableMethods } from 'react-native-gesture-handler/ReanimatedSwipeable';
import Animated, { FadeOut, LinearTransition, useAnimatedStyle, useSharedValue, withDelay, withRepeat, withSequence, withTiming } from 'react-native-reanimated';

import { Avatar, BigButton, Chip, Seg } from '@/components/brand/bits';
import { WaitingToSend } from '@/components/brand/error-state';
import { Icon, type IconName } from '@/components/brand/icons';
import { AttachedImage, AudioChip, LinkChip } from '@/components/review/attachments';
import { DrawingOverlay } from '@/components/review/draw-layer';
import { SaveNotesButton, SaveNotesSheet } from '@/components/review/save-notes-sheet';
import { Color, Font, themed } from '@/constants/brand';
import { sendNotes as saveSend, unsendNotes } from '@/lib/flow';
import { person } from '@/lib/people';
import { editorName, type Project } from '@/lib/projects';
import { fmt, fmtRange, type Note, type NoteKind } from '@/lib/review';
import { addReply, deleteNoteLater, drafts as draftsOf, repliesFor, sentNotes, updateNotes, useReviewData, versionNumber } from '@/lib/review-store';
import { AI_FAIL, aiCall } from '@/lib/ai';
import { useSignedUrl } from '@/lib/storage';
import { useAuth } from '@/providers/auth-provider';
import { retryQueued } from '@/lib/offline-queue';
import { useOverlay } from '@/providers/overlay-provider';
import { useProject, useProjects } from '@/providers/projects-provider';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const ATT_LABEL: Partial<Record<NoteKind, string>> = { draw: 'Drawing', voice: 'Voice', range: 'Range', image: 'Image' };
const ATT_ICON: Partial<Record<NoteKind, IconName>> = { draw: 'pen', voice: 'mic', range: 'range', image: 'image' };

function AttChip({ kind, big, audioPath }: { kind: NoteKind; big?: boolean; audioPath?: string | null }) {
  const label = ATT_LABEL[kind];
  if (!label) return null;
  // A voice note is one chip, like the prototype's .att "🎙 Voice" — tap it to play the clip.
  if (kind === 'voice' && audioPath) return <VoiceAtt path={audioPath} big={big} />;
  return (
    <View style={[styles.att, big && styles.attBig]}>
      <Icon name={ATT_ICON[kind]!} size={12} color={Color.text2} />
      <Text style={styles.attText}>{label}</Text>
    </View>
  );
}

function VoiceAtt({ path, big }: { path: string; big?: boolean }) {
  const src = useSignedUrl(path);
  const player = useAudioPlayer(src ? { uri: src } : null);
  const status = useAudioPlayerStatus(player);
  const total = status.duration || 0;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={status.playing ? 'Pause voice note' : 'Play voice note'}
      hitSlop={8}
      onPress={() => {
        if (!src) return;
        if (status.playing) player.pause();
        else {
          if (status.didJustFinish || (total && status.currentTime >= total - 0.1)) player.seekTo(0);
          player.play();
        }
      }}
      style={({ pressed }) => [styles.att, big && styles.attBig, pressed && { opacity: 0.6 }]}>
      <Icon name={status.playing ? 'pause' : 'mic'} size={12} color={status.playing ? Color.violet : Color.text2} />
      <Text style={styles.attText}>{status.playing ? `Voice · ${fmt(status.currentTime)}` : 'Voice'}</Text>
    </Pressable>
  );
}

/* ================= NotesSheet ================= */

function Shimmer({ children, on }: { children: string; on: boolean }) {
  const o = useSharedValue(1);
  useEffect(() => {
    o.value = on ? withRepeat(withSequence(withTiming(0.35, { duration: 550 }), withTiming(1, { duration: 550 })), -1) : withTiming(1);
  }, [on, o]);
  const style = useAnimatedStyle(() => ({ opacity: o.value }));
  return <Animated.Text style={[styles.ntxt, style]}>{children}</Animated.Text>;
}

function NoteThumb({ picture, n }: { picture: ImageSource | null; n: Note }) {
  const drawing = useSignedUrl(n.drawing_path);
  return (
    <View style={styles.nt}>
      {picture && <Image source={picture} style={StyleSheet.absoluteFill} contentFit="cover" contentPosition={{ left: `${(n.time_seconds * 9) % 100}%`, top: '40%' }} />}
      {drawing ? (
        <Image source={{ uri: drawing }} style={StyleSheet.absoluteFill} contentFit="fill" />
      ) : n.drawing_svg ? (
        <DrawingOverlay svg={n.drawing_svg} />
      ) : n.kind === 'draw' ? (
        <View style={styles.ringMark} />
      ) : (
        <View style={styles.pdot} />
      )}
    </View>
  );
}

/** The picture, voice clip and link a note carries (tap to open / play). */
function NoteExtras({ n }: { n: Note }) {
  const audio = n.kind === 'voice' ? null : n.audio_path; // a voice note plays from its Voice chip
  // Made offline: "Waiting to send" until the outbox sends it.
  const waiting = n.pending ? <WaitingToSend failed={n.failed} onRetry={() => retryQueued(n.id)} /> : null;
  if (!n.image_path && !audio && !n.link_url) return waiting && <View style={{ marginTop: 6 }}>{waiting}</View>;
  return (
    <View style={styles.extras}>
      {n.image_path && <AttachedImage path={n.image_path} size={44} />}
      <View style={{ gap: 6, flexShrink: 1, minWidth: 0 }}>
        {waiting}
        {audio && <AudioChip path={audio} />}
        {n.link_url && <LinkChip url={n.link_url} />}
      </View>
    </View>
  );
}

/** Swipe left to show Delete (like Mail). Hidden while notes fly out. */
/** Wraps a note row: when it's the one you jumped to, scroll to it and light it up for 1.5 s. */
export function FocusRow({ on, children }: { on: boolean; children: ReactNode }) {
  const ref = useRef<HostInstance>(null);
  const { scrollSheetTo } = useOverlay();
  const glow = useSharedValue(0);
  useEffect(() => {
    if (!on) return;
    // Wait for the sheet to slide up, then scroll and glow (1.2 s on, 0.3 s fade).
    const timer = setTimeout(() => {
      scrollSheetTo(ref.current);
      glow.set(withSequence(withTiming(1, { duration: 120 }), withDelay(1080, withTiming(0, { duration: 300 }))));
    }, 460);
    return () => clearTimeout(timer);
  }, [on, glow, scrollSheetTo]);
  const tint = useAnimatedStyle(() => ({ opacity: glow.get() }));
  return (
    <View ref={ref}>
      {children}
      <Animated.View pointerEvents="none" style={[styles.focusTint, tint]} />
    </View>
  );
}

/** Pins on top of each other: pick which note to open. */
export function PinChooser({ notes, onPick }: { notes: Note[]; onPick: (n: Note) => void }) {
  return (
    <View>
      <Text style={[styles.nheadTitle, { marginTop: 4, marginBottom: 10 }]}>{notes.length} notes here</Text>
      {notes.map((n) => (
        <Pressable key={n.id} accessibilityRole="button" onPress={() => onPick(n)} style={({ pressed }) => [styles.pickRow, pressed && { opacity: 0.7 }]}>
          <Avatar k={n.by_key} size={24} />
          <Text style={styles.ntime}>{fmt(n.time_seconds)}</Text>
          <Text style={[styles.ntxt, styles.flex, { marginTop: 0 }]} numberOfLines={1}>
            {n.body || (n.kind === 'draw' ? 'Drawing' : n.kind === 'voice' ? 'Voice note' : 'Pin')}
          </Text>
          <Icon name="chev" size={16} color={Color.meta} />
        </Pressable>
      ))}
    </View>
  );
}

function DraftRow({
  n,
  picture,
  tidying,
  flyIndex,
  register,
  onEdit,
  onDelete,
  focused = false,
}: {
  focused?: boolean;
  n: Note;
  picture: ImageSource | null;
  tidying: boolean;
  flyIndex: number | null;
  register: (id: string, m: SwipeableMethods | null) => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const fly = useSharedValue(0);

  useEffect(() => {
    if (flyIndex !== null) fly.value = withDelay(flyIndex * 90, withTiming(1, { duration: 420 }));
  }, [flyIndex, fly]);

  // .fly in index.html: slide up and away while fading.
  const flyStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: fly.value * 160 }, { translateY: fly.value * -71 }],
    opacity: 1 - fly.value,
  }));

  return (
    <Animated.View layout={LinearTransition.duration(250)} exiting={FadeOut.duration(220)} style={flyStyle}>
      <FocusRow on={focused}>
      <Swipeable
        ref={(m) => register(n.id, m)}
        enabled={flyIndex === null}
        friction={1.6}
        rightThreshold={44}
        overshootRight={false}
        renderRightActions={
          flyIndex === null
            ? (_p, _t, methods) => (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Delete note"
                  onPress={() => {
                    methods.close();
                    onDelete();
                  }}
                  style={styles.ndel}>
                  <Icon name="trash" size={20} color={Color.white} />
                  <Text style={styles.ndelText}>Delete</Text>
                </Pressable>
              )
            : undefined
        }>
        <View style={styles.nrow}>
          <NoteThumb picture={picture} n={n} />
          <View style={styles.flex}>
            <Text style={styles.ntime}>{fmtRange(n)}</Text>
            {n.body ? <Shimmer on={tidying}>{n.body}</Shimmer> : null}
            <AttChip kind={n.kind} big audioPath={n.audio_path} />
            <NoteExtras n={n} />
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel="Edit" onPress={onEdit} hitSlop={6} style={styles.editBtn}>
            <Icon name="pen" size={20} strokeWidth={1.6} color="#DDDDDD" />
          </Pressable>
        </View>
      </Swipeable>
      </FocusRow>
    </Animated.View>
  );
}

export function NotesSheet(props: NotesSheetProps) {
  const project = useProject(props.projectId);
  if (!project) return null;
  return <NotesBody {...props} />;
}

type NotesSheetProps = {
  projectId: string;
  picture: ImageSource | null;
  initialTab?: 'send' | 'all';
  onEditDraft: (n: Note) => void;
  onApprove: () => void;
  onSent: () => void;
  /** Open on this note: right tab, scrolled to it, lit up for 1.5 s. */
  focusId?: string | null;
  /** Tap a sent note: jump the video to it. */
  onSeekNote?: (n: Note) => void;
  /** Opened from "Send notes": the drafts fly out right away (prototype sendNotes). */
  autoSend?: boolean;
};

function NotesBody({
  projectId,
  picture,
  initialTab = 'send',
  onEditDraft,
  onApprove,
  onSent,
  focusId,
  onSeekNote,
  autoSend,
}: NotesSheetProps) {
  const project = useProject(projectId) as Project;
  const data = useReviewData(projectId);
  const { refreshProject, setLocal } = useProjects();
  const { closeSheet, openSheet, toast } = useOverlay();
  const { reloadProfile } = useAuth();
  const focus = focusId ? data.notes.find((n) => n.id === focusId) : undefined;
  const [tab, setTab] = useState<'send' | 'all'>(focus ? (focus.status === 'draft' ? 'send' : 'all') : initialTab);
  const [nv, setNv] = useState(0);
  const [doneOpen, setDoneOpen] = useState(!!focus?.done);
  const [tidying, setTidying] = useState(false);
  const [flying, setFlying] = useState(false);
  const autoSent = useRef(false);
  const swipes = useRef(new Map<string, SwipeableMethods>());
  const register = (rowId: string, m: SwipeableMethods | null) => {
    if (m) swipes.current.set(rowId, m);
    else swipes.current.delete(rowId);
  };

  const ed = editorName(project);
  const send = draftsOf(data);
  const allSent = sentNotes(data);
  const all = allSent.filter((n) => !nv || versionNumber(data, n.version_id) === nv);
  const openA = all.filter((n) => !n.done);
  const doneA = all.filter((n) => n.done);
  const versions = [0, ...Array.from(new Set(allSent.map((n) => versionNumber(data, n.version_id)))).sort()];
  const v = project.current_version;

  async function tidy() {
    const worded = send.filter((d) => d.body.trim());
    if (!worded.length) {
      toast('Nothing to tidy · add words to a note', undefined, false);
      return;
    }
    setTidying(true);
    try {
      const r = await aiCall<{ notes: { id: string; text: string }[] }>('tidy', {
        projectId,
        notes: worded.map((d) => ({ id: d.id, time: d.time_seconds, text: d.body })),
      });
      if (!r.data || !Array.isArray(r.data.notes)) {
        toast(AI_FAIL[r.fail ?? 'bad'], undefined, false);
        return;
      }
      // Only notes the AI really changed; the old words are kept for Undo.
      const before = new Map(worded.map((d) => [d.id, d.body]));
      const changed = r.data.notes.filter(
        (x) => x && typeof x.text === 'string' && before.has(x.id) && x.text.trim() && x.text !== before.get(x.id),
      );
      await Promise.all(changed.map((x) => updateNotes(projectId, [x.id], { body: x.text })));
      reloadProfile();
      if (!changed.length) {
        toast('Already tidy · nothing changed');
        return;
      }
      toast(
        `Tidied ${changed.length} note${changed.length === 1 ? '' : 's'} · same meaning, shorter`,
        () => {
          Promise.all(changed.map((x) => updateNotes(projectId, [x.id], { body: before.get(x.id)! }))).catch((e) =>
            console.warn('[ai] tidy undo failed', e),
          );
        },
        true,
        5000,
      );
    } catch (e) {
      console.warn('[ai] tidy failed', e);
      toast(AI_FAIL.busy, undefined, false);
    } finally {
      setTidying(false);
    }
  }

  /** ⤓ Save notes: the notes this tab shows (prototype exportNotes reads the rows on screen). */
  function saveNotes() {
    const list = tab === 'send' ? send : [...openA, ...doneA];
    const who = (n: Note) => (n.by_key === 'M' ? 'You' : person(n.by_key).name);
    openSheet(
      <SaveNotesSheet
        title={`${project.name} · v${v}`}
        projectName={project.name}
        rows={list.map((n) => ({ note: n, who: who(n), version: data.versions.find((x) => x.id === n.version_id) ?? null }))}
      />,
    );
  }

  async function sendAll() {
    if (!project || !send.length) return;
    const n = send.length;
    const sent = [...send];
    // Close any open Delete first, then the rows fly out one by one.
    swipes.current.forEach((m) => m.close());
    await sleep(swipes.current.size ? 220 : 0);
    setFlying(true);
    await sleep(n * 90 + 420);
    const res = await saveSend(project, sent);
    if (res.error) {
      setFlying(false);
      toast(res.error);
      return;
    }
    await updateNotes(projectId, sent.map((d) => d.id), { status: 'sent' });
    setLocal(projectId, { new_version: false, turn: 'them' });
    closeSheet();
    onSent();
    refreshProject(projectId);
    toast(`${n} note${n > 1 ? 's' : ''} sent to ${ed}`, async () => {
      await unsendNotes(project, sent);
      await updateNotes(projectId, sent.map((d) => d.id), { status: 'draft' });
      setLocal(projectId, { new_version: true, turn: 'me' });
      refreshProject(projectId);
    });
  }

  // Opened from "Send notes" (prototype sendNotes): the drafts fly out right away.
  useEffect(() => {
    if (!autoSend || autoSent.current) return;
    autoSent.current = true;
    const t = setTimeout(() => sendAll(), 450);
    return () => clearTimeout(t);
    // Runs once when the sheet opens from "Send notes".
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoSend]);

  return (
    <View>
      <View style={styles.nhead}>
        <Text style={styles.nheadTitle}>Notes</Text>
        <SaveNotesButton onPress={saveNotes} />
        <Seg notes options={[['send', `To send ${send.length}`], ['all', `All ${allSent.length}`]] as const} value={tab} onChange={setTab} style={{ alignSelf: 'center' }} />
      </View>

      {tab === 'send' ? (
        <>
          <Text style={styles.meta}>Drafts on v{v} · only you see them</Text>
          <View>
            {send.length ? (
              send.map((n, i) => (
                <DraftRow
                  key={n.id}
                  focused={n.id === focusId}
                  n={n}
                  picture={picture}
                  tidying={tidying}
                  flyIndex={flying ? i : null}
                  register={register}
                  onEdit={() => onEditDraft(n)}
                  onDelete={() => {
                    const undo = deleteNoteLater(projectId, n.id);
                    toast('Note deleted', undo);
                  }}
                />
              ))
            ) : (
              <Text style={styles.empty}>No notes yet · tap the video to pin one</Text>
            )}
          </View>
          <View style={styles.nsend}>
            {send.length ? (
              <>
                <Pressable accessibilityRole="button" onPress={tidy} disabled={tidying} style={({ pressed }) => [styles.ntidy, pressed && { backgroundColor: Color.controlPressed }]}>
                  <Icon name="spark" size={16} />
                  <Text style={styles.ntidyText}>TIDY UP</Text>
                </Pressable>
                <BigButton label={`Send ${send.length} note${send.length > 1 ? 's' : ''} to ${ed}`} onPress={sendAll} style={styles.flex} />
              </>
            ) : (
              <BigButton label={`Approve v${v}`} onPress={onApprove} style={styles.flex} />
            )}
          </View>
        </>
      ) : (
        <>
          <Chip label={nv ? `v${nv}` : 'All versions'} height={30} onPress={() => setNv(versions[(versions.indexOf(nv) + 1) % versions.length])} style={{ marginTop: 4, marginBottom: 2 }}>
            <Icon name="down" size={14} />
          </Chip>
          <View>
            {openA.length ? (
              openA.map((n) => (
                <FocusRow key={n.id} on={n.id === focusId}>
                  <AllRow
                    n={n}
                    picture={picture}
                    v={v}
                    nv={versionNumber(data, n.version_id)}
                    projectId={projectId}
                    onSeek={onSeekNote && (() => onSeekNote(n))}
                    openReply={() => openSheet(<ReplySheet projectId={projectId} note={n} onDone={() => openSheet(<NotesSheet {...{ projectId, picture, onEditDraft, onApprove, onSent, onSeekNote }} initialTab="all" />)} />)}
                  />
                </FocusRow>
              ))
            ) : (
              <Text style={styles.empty}>Nothing open · every note is ticked</Text>
            )}
          </View>
          {doneA.length > 0 && (
            <>
              <Pressable accessibilityRole="button" onPress={() => setDoneOpen((o) => !o)} style={styles.ndone}>
                <Text style={styles.ndoneText}>Done · {doneA.length}</Text>
                <View style={{ transform: [{ rotate: doneOpen ? '180deg' : '0deg' }] }}>
                  <Icon name="down" size={16} color={Color.text2} />
                </View>
              </Pressable>
              {doneOpen &&
                doneA.map((n) => (
                  <FocusRow key={n.id} on={n.id === focusId}>
                    <AllRow n={n} picture={picture} v={v} nv={versionNumber(data, n.version_id)} projectId={projectId} onSeek={onSeekNote && (() => onSeekNote(n))} openReply={() => openSheet(<ReplySheet projectId={projectId} note={n} onDone={() => openSheet(<NotesSheet {...{ projectId, picture, onEditDraft, onApprove, onSent, onSeekNote }} initialTab="all" />)} />)} />
                  </FocusRow>
                ))}
            </>
          )}
          <View style={{ height: 20 }} />
        </>
      )}
    </View>
  );
}

function AllRow({ n, picture, v, nv, projectId, openReply, onSeek }: { n: Note; picture: ImageSource | null; v: number; nv: number; projectId: string; openReply: () => void; onSeek?: () => void }) {
  const who = n.by_key === 'M' ? 'You' : person(n.by_key).name;
  return (
    <View style={[styles.nrow, n.done && { opacity: 0.35 }]}>
      <Pressable accessibilityRole="button" accessibilityLabel={`Go to ${fmt(n.time_seconds)}`} disabled={!onSeek} onPress={onSeek}>
        <NoteThumb picture={picture} n={n} />
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel={`Go to ${fmt(n.time_seconds)}`} disabled={!onSeek} onPress={onSeek} style={styles.flex}>
        <View style={styles.nwho}>
          <Avatar k={n.by_key} size={20} />
          <Text style={styles.nwhoName}>{who}</Text>
          <Text style={styles.ntime}>{fmt(n.time_seconds)}</Text>
          {nv < v && !n.done && <Text style={styles.nfrom}>FROM V{nv} · OPEN</Text>}
        </View>
        {n.body ? <Text style={styles.ntxt}>{n.body}</Text> : null}
        <AttChip kind={n.kind} big audioPath={n.audio_path} />
        <NoteExtras n={n} />
        {n.reply_text && (
          <View style={styles.nrep}>
            <Avatar k={n.reply_by_key ?? 'L'} size={18} />
            <Text style={styles.nrepText}>{n.reply_text}</Text>
          </View>
        )}
        <NoteReplies projectId={projectId} noteId={n.id} />
        <Pressable accessibilityRole="button" onPress={openReply} hitSlop={8}>
          <Text style={styles.nreply}>Reply</Text>
        </Pressable>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={n.done ? 'Reopen' : 'Mark done'}
        onPress={async () => {
          const done = !n.done;
          await updateNotes(projectId, [n.id], { done });
        }}
        hitSlop={8}
        style={[styles.circ, n.done && styles.circOn]}>
        {n.done && <Icon name="check" size={16} strokeWidth={2.4} />}
      </Pressable>
    </View>
  );
}

/* ================= replies under a note (027) ================= */

/** Every reply under a note, oldest first, drawn like the note's reply line (avatar + text). */
export function NoteReplies({ projectId, noteId }: { projectId: string; noteId: string }) {
  const data = useReviewData(projectId);
  const list = repliesFor(data, noteId);
  if (!list.length) return null;
  return (
    <>
      {list.map((r) => (
        <View key={r.id} style={[styles.nrep, r.pending && { opacity: 0.6 }]}>
          <Avatar k={r.author_id ?? 'X'} size={18} />
          <Text style={styles.nrepText}>{r.body}</Text>
        </View>
      ))}
    </>
  );
}

/* ================= ReplySheet ================= */

/**
 * Reply under a note. `whoKey` / `whoName` say whose note it is as THIS phone sees it
 * (the editor's phone passes the creator); the creator's phone uses the note's own key.
 */
export function ReplySheet({ projectId, note, onDone, whoKey, whoName }: { projectId: string; note: Note; onDone: () => void; whoKey?: string; whoName?: string }) {
  const { toast } = useOverlay();
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const input = useRef<TextInputInstance>(null);
  useEffect(() => {
    const t = setTimeout(() => input.current?.focus(), 350);
    return () => clearTimeout(t);
  }, []);
  return (
    <View>
      <View style={styles.noteHead}>
        <Avatar k={whoKey ?? note.by_key} size={26} />
        <Text style={styles.noteHeadText}>
          Reply to {whoName ?? (note.by_key === 'M' ? 'your note' : person(note.by_key).name)} · {fmt(note.time_seconds)}
        </Text>
      </View>
      <View style={styles.quote}>
        <Text style={styles.t15}>{note.body}</Text>
      </View>
      <TextInput
        ref={input}
        value={text}
        onChangeText={setText}
        multiline
        placeholder="Write a reply"
        placeholderTextColor={Color.meta}
        selectionColor={Color.violet}
        keyboardAppearance="dark"
        style={[styles.noteInput, { minHeight: 70, flex: 0 }]}
      />
      <View style={{ flexDirection: 'row', justifyContent: 'flex-end', marginTop: 10 }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Send reply"
          disabled={sending}
          onPress={async () => {
            const v = text.trim();
            if (!v) return;
            setSending(true);
            const err = await addReply(projectId, note.id, v);
            setSending(false);
            if (err) return toast(err);
            onDone();
            toast('Reply sent');
          }}
          style={styles.sendCircle}>
          <Icon name="up" size={22} strokeWidth={2.4} color={Color.black} />
        </Pressable>
      </View>
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  flex: {
    flex: 1,
    minWidth: 0,
  },
  meta: {
    fontFamily: Font.regular,
    fontSize: 14,
    lineHeight: 20,
    color: Color.meta,
    marginTop: 2,
  },
  t15: {
    fontFamily: Font.regular,
    fontSize: 15,
    lineHeight: 22,
    color: Color.white,
  },
  att: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 5,
    height: 24,
    paddingHorizontal: 8,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#3A3A42',
  },
  attBig: {
    height: 26,
    borderRadius: 14,
    paddingHorizontal: 10,
    marginTop: 8,
  },
  attText: {
    fontFamily: Font.medium,
    fontSize: 14,
    lineHeight: 18,
    color: Color.text2,
  },
  noteHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 4,
    marginBottom: 12,
  },
  noteHeadText: {
    fontFamily: Font.semibold,
    fontSize: 15,
    lineHeight: 20,
    color: Color.white,
  },
  noteRow: {
    flexDirection: 'row',
    gap: 10,
  },
  noteThumb: {
    width: 46,
    height: 62,
    borderRadius: 4,
    overflow: 'hidden',
    backgroundColor: Color.control,
  },
  drawthumb: {
    width: 68,
    aspectRatio: 9 / 16,
    borderRadius: 6,
    overflow: 'hidden',
    backgroundColor: Color.control,
  },
  noteInput: {
    flex: 1,
    minHeight: 62,
    backgroundColor: Color.surface,
    borderRadius: 8,
    borderWidth: 1.5,
    borderColor: Color.control,
    paddingHorizontal: 14,
    paddingTop: 13,
    paddingBottom: 13,
    fontFamily: Font.regular,
    fontSize: 15,
    lineHeight: 22,
    color: Color.white,
    textAlignVertical: 'top',
  },
  noteTools: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 12,
  },
  noteTool: {
    width: 38,
    height: 38,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: Color.violet,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hint: {
    fontFamily: Font.regular,
    fontSize: 14,
    lineHeight: 20,
    color: Color.meta,
    textAlign: 'center',
    marginTop: 10,
  },
  nhead: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 2,
    marginBottom: 4,
  },
  nheadTitle: {
    fontFamily: Font.bold,
    fontSize: 22,
    lineHeight: 28,
    color: Color.white,
  },
  nsw: {
    overflow: 'hidden',
  },
  // No red in our palette: Delete is Control grey with a white trash icon.
  ndel: {
    width: 88,
    backgroundColor: Color.control,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  ndelText: {
    fontFamily: Font.semibold,
    fontSize: 15,
    lineHeight: 20,
    color: Color.white,
  },
  extras: {
    flexDirection: 'row',
    gap: 10,
    alignItems: 'flex-start',
    marginTop: 10,
  },
  focusTint: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(142,108,255,0.22)', borderRadius: 4 },
  pickRow: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52, borderBottomWidth: 1, borderBottomColor: Color.control },
  nrow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 14,
    paddingVertical: 16,
    borderBottomWidth: 1,
    borderBottomColor: Color.control,
    backgroundColor: Color.surface,
  },
  nt: {
    width: 48,
    height: 64,
    borderRadius: 6,
    overflow: 'hidden',
    backgroundColor: Color.control,
  },
  pdot: {
    position: 'absolute',
    left: 8,
    bottom: 12,
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: Color.violet,
    borderWidth: 2,
    borderColor: Color.white,
  },
  ringMark: {
    position: 'absolute',
    left: 8,
    top: 22,
    width: 30,
    height: 22,
    borderRadius: 15,
    borderWidth: 2,
    borderColor: Color.violet,
  },
  ntime: {
    fontFamily: Font.mono,
    fontSize: 14,
    lineHeight: 18,
    color: Color.text2,
  },
  ntxt: {
    fontFamily: Font.regular,
    fontSize: 17,
    lineHeight: 24,
    color: Color.white,
    marginTop: 6,
  },
  editBtn: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nsend: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingTop: 14,
    paddingBottom: 6,
  },
  ntidy: {
    height: 48,
    paddingHorizontal: 18,
    borderRadius: 12,
    backgroundColor: Color.control,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  ntidyText: {
    fontFamily: Font.display,
    fontSize: 20,
    lineHeight: 25,
    paddingTop: 2,
    letterSpacing: 0.6,
    color: Color.white,
  },
  empty: {
    fontFamily: Font.regular,
    fontSize: 14,
    lineHeight: 20,
    color: Color.meta,
    textAlign: 'center',
    paddingVertical: 30,
    paddingHorizontal: 10,
  },
  nwho: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  nwhoName: {
    fontFamily: Font.semibold,
    fontSize: 16,
    lineHeight: 20,
    color: Color.white,
  },
  nfrom: {
    fontFamily: Font.bold,
    fontSize: 14,
    lineHeight: 18,
    letterSpacing: 0.3,
    color: Color.yellow,
  },
  nrep: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 10,
    paddingLeft: 10,
    borderLeftWidth: 2,
    borderLeftColor: '#3A3A42',
  },
  nrepText: {
    flex: 1,
    fontFamily: Font.regular,
    fontSize: 15,
    lineHeight: 20,
    color: Color.text2,
  },
  nreply: {
    marginTop: 12,
    fontFamily: Font.medium,
    fontSize: 15,
    lineHeight: 20,
    color: Color.meta,
  },
  circ: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: Color.meta,
    alignItems: 'center',
    justifyContent: 'center',
  },
  circOn: {
    backgroundColor: '#3A3A40',
    borderColor: '#3A3A40',
  },
  ndone: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 18,
  },
  ndoneText: {
    fontFamily: Font.medium,
    fontSize: 15,
    lineHeight: 20,
    color: Color.text2,
  },
  quote: {
    padding: 12,
    borderRadius: 12,
    backgroundColor: Color.control,
    marginBottom: 10,
  },
}));
