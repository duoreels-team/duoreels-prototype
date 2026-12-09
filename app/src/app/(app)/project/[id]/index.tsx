/**
 * The project screen = the review screen (prototype: V.project returns V.review).
 * Top bar, video, time row, strip, decision bar (#decide) and tool bar all follow
 * the project's state, exactly like the prototype's V.review + drawBottom().
 */
import { Image, type ImageSource } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as VideoThumbnails from 'expo-video-thumbnails';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, PanResponder, Pressable, StyleSheet, Text, View, type ViewInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Avatar, IconButton, Tag } from '@/components/brand/bits';
import { Icon } from '@/components/brand/icons';
import { FrameNotes } from '@/components/review/frame-notes';
import { DButton, DecisionBar, DrawSwatches, DrawToolBar, ToolBar, VoiceBar, type ToolKey } from '@/components/review/bars';
import { DownloadOverlay } from '@/components/review/download-overlay';
import { captureDrawing, DRAW_COLORS, DrawingOverlay, DrawLayer, strokesToSvg, type DrawTool, type Stroke } from '@/components/review/draw-layer';
import { NoteSheet, type Drawing, type NoteDraft } from '@/components/review/note-sheet';
import { NotesSheet } from '@/components/review/note-sheets';
import { ApproveSheet, DetailsSheet, EditProjectSheet, SendSheet, useAskActions, usePayProject, VersionsSheet } from '@/components/review/project-sheets';
import { ProjectSheet } from '@/components/home/project-sheet';
import { useInviteEditor } from '@/components/new-project/invite-editor';
import { Stage, type Clock } from '@/components/review/stage';
import { Strip } from '@/components/review/strip';
import { VoiceReviewSheet } from '@/components/review/voice-review-sheet';
import { useDemo } from '@/components/review/use-demo';
import { ProjectMissing } from '@/components/brand/project-missing';
import { useIsDemo } from '@/lib/account';
import { Color, Font } from '@/constants/brand';
import { approve as saveApprove } from '@/lib/flow';
import { centsUsd, releaseProjectPayment, usePaymentsEnabled, useProjectPayment } from '@/lib/payments';
import { isRealKey } from '@/lib/people';
import { dotDate, editorName } from '@/lib/projects';
import { addDays, canNote, fmt, money, reviewSubtitle, usd, versionPicture, versionVideoUrl, whoKey, type Note, type Version } from '@/lib/review';
import { addNote, currentVersion, drafts as draftsOf, loadReview, pins as pinsOf, useReviewData, useWatchReview } from '@/lib/review-store';
import { useSignedUrl } from '@/lib/storage';
import { transcribeClip, useVoiceRecorder } from '@/lib/voice';
import { useOverlay } from '@/providers/overlay-provider';
import { useProject, useProjects } from '@/providers/projects-provider';

type Mode = null | 'voice' | 'voiceWorking' | 'voiceDone' | 'voiceFail' | 'range' | 'draw';

function useVersionMedia(v: Version | null) {
  const [picture, setPicture] = useState<ImageSource | null>(null);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    if (!v) return;
    versionPicture(v).then((p) => live && setPicture(p));
    versionVideoUrl(v).then((u) => live && setVideoUrl(u));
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

export default function ReviewScreen() {
  const { id, download } = useLocalSearchParams<{
    id: string;
    download?: string;
  }>();
  const insets = useSafeAreaInsets();
  const project = useProject(id);
  const payOn = usePaymentsEnabled();
  const { payment, reload: reloadPayment } = useProjectPayment(id);
  const { pay, busy: paying } = usePayProject(project, reloadPayment);
  const inviteEditor = useInviteEditor(project);
  const data = useReviewData(id);
  const { refreshProject, setLocal, update, removeLater } = useProjects();
  const { openSheet, closeSheet, toast } = useOverlay();
  const demo = useDemo();
  const isDemo = useIsDemo();
  const { askYes, askNo } = useAskActions(id);
  const voice = useVoiceRecorder();

  // Versions › an older one: the same screen, read-only, with that version's notes (viewNum).
  const [viewNum, setViewNum] = useState<number | null>(null);
  const latest = currentVersion(data);
  const cur = (viewNum ? data.versions.find((x) => x.number === viewNum) : null) ?? latest;
  const old = !!cur && !!latest && cur.id !== latest.id;
  const prev = data.versions.length > 1 ? data.versions[data.versions.length - 2] : null;
  const { picture, videoUrl } = useVersionMedia(cur);
  const prevMedia = useVersionMedia(prev);

  const v = project?.current_version ?? 0;
  const dur = Math.max(1, Number(cur?.duration_seconds) || project?.duration_seconds || 30);
  const can = project ? canNote(project) && !old : false;
  const draftList = draftsOf(data);
  const pinList = old && cur ? data.notes.filter((x) => x.version_id === cur.id && x.status === 'sent' && (x.by_key === 'M' || x.kind === 'pin')).map((x) => ({ id: x.id, t: x.time_seconds, by: x.by_key })) : pinsOf(data);

  const [t, setT] = useState(() => (project && (project.new_version || !project.current_version) ? (project.current_version ? 2 : 0) : 12));
  const [clock, setClock] = useState<Clock>({
    playing: false,
    seekNonce: 0,
    seekTo: t,
  });
  const [mode, setMode] = useState<Mode>(null);
  const [range, setRange] = useState({ a: 12, b: 16 });
  const [tool, setTool] = useState<DrawTool>('pen');
  const [drawColor, setDrawColor] = useState(DRAW_COLORS[0]);
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const drawSize = useRef({ w: 1, h: 1 });
  const drawCapture = useRef<ViewInstance>(null);
  // A note you were writing when you tapped Draw in the note sheet.
  const pendingNote = useRef<{ t: number; b?: number | null; draft?: NoteDraft; edit?: Note } | null>(null);
  const [cmp, setCmp] = useState(false);
  const [split, setSplit] = useState(50);
  const [full, setFull] = useState(false);
  const [hideBar, setHideBar] = useState(false);
  const [, setCd] = useState(10);
  const [voiceSecs, setVoiceSecs] = useState(0);
  const [voiceCount, setVoiceCount] = useState(0);
  // Video time when you started talking: each part is pinned at this + where it starts in the clip.
  const voiceStartT = useRef(0);
  const tNow = useRef(t);
  useEffect(() => {
    tNow.current = t;
  }, [t]);
  const [downloading, setDownloading] = useState(download === '1');
  const [cmpPics, setCmpPics] = useState<{
    a: ImageSource | null;
    b: ImageSource | null;
  }>({ a: null, b: null });

  useEffect(() => {
    loadReview(id);
  }, [id]);
  useWatchReview(id);

  // Swipe-back is off for this whole screen (see (app)/_layout): the strip, range and
  // drawing all drag sideways. Leave with the back button.

  /* ---------- clock ---------- */

  const seek = useCallback(
    (time: number) => {
      const tt = Math.max(0, Math.min(dur, time));
      setT(tt);
      setClock((c) => ({ ...c, seekTo: tt, seekNonce: c.seekNonce + 1 }));
    },
    [dur],
  );

  const playpause = useCallback(() => {
    setClock((c) => {
      const playing = !c.playing;
      if (playing && t >= dur - 0.2) return { playing, seekTo: 0, seekNonce: c.seekNonce + 1 };
      return { ...c, playing };
    });
  }, [t, dur]);

  const pause = useCallback(() => setClock((c) => (c.playing ? { ...c, playing: false } : c)), []);
  const onTime = useCallback((time: number) => setT(time), []);
  const onEnd = useCallback(() => setClock((c) => ({ ...c, playing: false })), []);

  /* ---------- the 10 s demo countdown while you wait (prototype RV.cd) ----------
     Demo account only: there the editor is a sample person, so "they" upload after 10 s.
     Everyone else waits for their real editor. */

  const waiting = isDemo && !!project && !can && !project.asks_extra_day && project.status !== 'done';
  const waitKey = `${project?.current_version}-${project?.turn}-${project?.status}`;
  useEffect(() => {
    if (!waiting || !project) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- restart the 10 s countdown when the state changes
    setCd(10);
    let n = 10;
    const timer = setInterval(() => {
      n -= 1;
      setCd(n);
      if (n <= 0) {
        clearInterval(timer);
        demo.upload(project);
      }
    }, 1000);
    return () => clearInterval(timer);
    // Restart only when the state changes, not on every project field.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waiting, waitKey]);

  useEffect(() => {
    // A new version arrives: close compare and the draw/range tools, show the bar again.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset per version
    setCmp(false);
    setHideBar(false);
    setMode(null);
    setViewNum(null);
  }, [v]);

  /* ---------- notes ---------- */

  const openNote = (o: { t: number; b?: number | null; kind?: Note['kind']; drawing?: Drawing | null; draft?: NoteDraft | null; edit?: Note; spot?: { x: number; y: number } }) => {
    pause();
    openSheet(
      <NoteSheet
        projectId={id}
        t={Math.round(o.t)}
        b={o.b}
        kind={o.kind}
        drawing={o.drawing}
        draft={o.draft}
        picture={picture}
        edit={o.edit}
        spot={o.spot}
        onSaved={(time) => seek(time)}
        onDraw={(draft) => {
          // Off to draw on this frame; Next brings you back to this note.
          closeSheet();
          pendingNote.current = { t: o.edit ? o.edit.time_seconds : o.t, b: o.b, draft, edit: o.edit };
          seek(o.edit ? o.edit.time_seconds : o.t);
          setStrokes([]);
          setTool('pen');
          setMode('draw');
        }}
      />,
    );
  };

  const openApprove = () => {
    if (!project) return;
    openSheet(
      <ApproveSheet
        projectId={id}
        onKeep={() => {
          closeSheet();
          toast(`Still reviewing v${project.current_version} · nothing paid`);
        }}
        onApprove={async () => {
          closeSheet();
          const res = await saveApprove(project);
          if (res.error) {
            toast(res.error);
            return;
          }
          setLocal(id, {
            status: 'done',
            done_kind: 'done',
            new_version: false,
            turn: 'them',
          });
          refreshProject(id);
          // The held payment goes to the editor now (or waits until they've set up payouts).
          const sent = payment?.status === 'paid' ? await releaseProjectPayment(id) : null;
          reloadPayment();
          const edName = editorName(project);
          setTimeout(
            () =>
              toast(
                sent === 'released' && payment
                  ? `Approved · ${centsUsd(payment.amount_cents)} sent to ${edName} · final is ready to download`
                  : sent === 'waiting'
                    ? `Approved · payment goes to ${edName} once they set up payouts`
                    : 'Approved · final is ready to download',
              ),
            300,
          );
        }}
      />,
    );
  };

  /* prototype sendAsk: "Send N notes to Leo?" then Send notes opens the list and sends. */
  const openSend = () => {
    if (!project) return;
    openSheet(<SendSheet projectId={id} count={draftList.length} onSend={() => openNotes('send', null, true)} />);
  };

  const openNotes = (tab: 'send' | 'all' = 'send', focusId: string | null = null, autoSend = false) => {
    if (mode === 'voiceDone') setMode(null);
    const sheet = (initialTab: 'send' | 'all') => (
      <NotesSheet
        projectId={id}
        picture={picture}
        initialTab={initialTab}
        focusId={focusId}
        autoSend={autoSend}
        onSeekNote={(n) => {
          // Tap a note: close the sheet and show that moment.
          closeSheet();
          pause();
          seek(n.time_seconds);
          lightPin(n.id);
        }}
        onEditDraft={(n) => {
          seek(n.time_seconds);
          closeSheet();
          setTimeout(() => openNote({ t: n.time_seconds, edit: n }), 420);
        }}
        onApprove={() => {
          closeSheet();
          setTimeout(openApprove, 420);
        }}
        onSent={() => setHideBar(false)}
      />
    );
    openSheet(sheet(tab));
  };

  /* ---------- tap a pin on the timeline → that note ---------- */

  const [activePin, setActivePin] = useState<string | null>(null);
  const pinTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lightPin = (noteId: string) => {
    setActivePin(noteId);
    if (pinTimer.current) clearTimeout(pinTimer.current);
    pinTimer.current = setTimeout(() => setActivePin(null), 1500);
  };
  // Tap a pin: the video stops on that second and the note shows on the picture, where it
  // was made. The list (NOTES) is for all of them; tap a note on the picture to open it there.
  const jumpToNote = (noteId: string) => {
    const n = data.notes.find((x) => x.id === noteId);
    if (!n) return;
    pause();
    seek(n.time_seconds);
    lightPin(n.id);
  };
  const onPin = (ids: string[]) => {
    const list = ids.map((x) => data.notes.find((n) => n.id === x)).filter((n): n is Note => !!n);
    if (list.length) jumpToNote(list.sort((a, b) => a.time_seconds - b.time_seconds)[0].id);
  };

  /* ---------- tools ---------- */

  async function startVoice() {
    if (!project || !cur) return;
    voiceStartT.current = tNow.current;
    if (!(await voice.start())) return;
    setMode('voice');
    setVoiceCount(0);
    // The video keeps playing while you talk.
    if (!clock.playing) playpause();
  }

  /** Done: upload the recording, transcribe it on the server, pin each part where you said it. */
  async function stopVoice() {
    pause();
    setMode('voiceWorking');
    const clip = await voice.stop();
    if (!clip || !cur) {
      setMode('voiceFail');
      return;
    }
    setVoiceSecs(clip.seconds);
    // The recording stays in Storage even if nothing is heard; no notes are made then.
    const { path, segments } = await transcribeClip(clip.uri, `${id}/voice`);
    if (!path || !segments?.length) {
      setMode('voiceFail');
      return;
    }
    // Check before anything is pinned: fix words, drop parts, then Add.
    const parts = segments.map((seg) => ({ at: Math.round(Math.min(Math.max(0, dur - 0.5), Math.max(0, voiceStartT.current + seg.start)) * 10) / 10, text: seg.text.trim() }));
    const vid = cur.id;
    setMode(null);
    openSheet(
      <VoiceReviewSheet
        parts={parts}
        onDiscard={closeSheet}
        onAdd={async (keep) => {
          closeSheet();
          let made = 0;
          for (const part of keep) {
            const note = await addNote(id, { version_id: vid, time_seconds: part.at, body: part.text.trim(), kind: 'voice', audio_path: path });
            if (note) made += 1;
          }
          if (made && keep[0]) seek(keep[0].at);
          setVoiceCount(made);
          setMode(made ? 'voiceDone' : 'voiceFail');
        }}
      />,
    );
  }

  function onTool(k: ToolKey) {
    if (!project) return;
    if (k === 'cover') {
      router.push(`/project/${id}/cover`);
      return;
    }
    if (k === 'text') {
      openNote({ t });
      return;
    }
    if (k === 'voice') {
      if (mode === 'voice') stopVoice();
      else startVoice();
      return;
    }
    pause();
    if (k === 'range') {
      const a = Math.min(Math.round(t), Math.max(0, Math.floor(dur) - 5));
      setRange({ a, b: Math.min(Math.floor(dur), a + 4) });
      setMode('range');
      return;
    }
    if (k === 'draw') {
      setStrokes([]);
      setTool('pen');
      setMode('draw');
    }
  }

  /* ---------- compare ---------- */

  async function toggleCompare() {
    if (cmp) {
      setCmp(false);
      return;
    }
    pause();
    const shot = async (url: string | null, still: ImageSource | null) => {
      if (!url) return still;
      try {
        return {
          uri: (
            await VideoThumbnails.getThumbnailAsync(url, {
              time: Math.round(t * 1000),
              quality: 0.7,
            })
          ).uri,
        };
      } catch {
        return still;
      }
    };
    const [a, b] = await Promise.all([shot(prevMedia.videoUrl, prevMedia.picture), shot(videoUrl, picture)]);
    setCmpPics({ a, b });
    setSplit(50);
    setCmp(true);
    toast(`Comparing v${v - 1} | v${v} · drag the line`, undefined, false);
  }

  const [stageW, setStageW] = useState(1);
  const stageWRef = useRef(1);
  useEffect(() => {
    stageWRef.current = stageW;
  }, [stageW]);
  function setSplitFromX(x: number) {
    setSplit(Math.min(95, Math.max(5, (x / stageWRef.current) * 100)));
  }
  // eslint-disable-next-line react-hooks/refs -- the handlers read refs only while a finger moves, never during render
  const cmpPan = useState(() =>
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: (e) => setSplitFromX(e.nativeEvent.locationX),
      onPanResponderMove: (e) => setSplitFromX(e.nativeEvent.locationX),
    }),
  )[0];

  /* ---------- what's on screen ---------- */

  const frameNotes = useMemo(
    () => (cur ? data.notes.filter((n) => n.version_id === cur.id && n.kind !== 'pin' && Math.abs(n.time_seconds - t) < 1.2 && (n.status === 'draft' ? n.by_key === 'M' && !old : true)) : []),
    [data.notes, cur, t],
  );
  const stageSize = useRef({ w: 1, h: 1 });
  const drawingHere = useMemo(() => {
    if (mode === 'draw' || !cur) return null;
    return data.notes.find((n) => n.version_id === cur.id && (n.drawing_path || n.drawing_svg) && Math.abs(n.time_seconds - t) < 2) ?? null;
  }, [mode, cur, data.notes, t]);
  const rangeBars = draftList.filter((d) => d.end_seconds).map((d) => ({ t: d.time_seconds, b: d.end_seconds! }));

  if (!project) return <ProjectMissing />;

  const ed = editorName(project);
  const edKey = project.editor_keys[0] ?? 'L';
  const noEditor = edKey === 'E';
  const n = draftList.length;
  const m = money(project);
  // Owner's project with a real editor and a price, payments on, nothing paid yet (null = loaded, none).
  const needsPay = payOn && !m.free && !noEditor && isRealKey(edKey) && !project.is_sample && payment === null;

  /* ---------- decision bar (drawBottom) ---------- */

  let decide: React.ReactNode = null;
  if (old && cur) {
    const nOld = data.notes.filter((x) => x.version_id === cur.id && x.status === 'sent' && x.kind !== 'pin').length;
    decide = (
      <DecisionBar icon="lock" title={`v${cur.number} · read only`} sub={`${nOld} note${nOld === 1 ? '' : 's'} from that round · tap a pin to see one`}>
        <DButton label={`Back to v${v}`} tone="control" onPress={() => setViewNum(null)} />
      </DecisionBar>
    );
  } else if (mode === 'voice') decide = <VoiceBar editorName={ed} seconds={voice.seconds} levels={voice.levels} onDone={stopVoice} />;
  else if (mode === 'voiceWorking')
    decide = (
      <DecisionBar icon="mic" title="Turning your voice into notes…" sub={voiceSecs ? `${fmt(voiceSecs)} of talk` : 'One moment'}>
        <ActivityIndicator color={Color.violet} />
      </DecisionBar>
    );
  else if (mode === 'voiceFail')
    decide = (
      <DecisionBar icon="mic" title="Couldn't hear anything" sub="Your recording is kept · Try again" onHide={() => setMode(null)}>
        <DButton label="Try again" onPress={startVoice} />
      </DecisionBar>
    );
  else if (mode === 'voiceDone')
    decide = (
      <DecisionBar icon="spark" title={`${voiceCount} note${voiceCount === 1 ? '' : 's'} from your voice`} sub="Pinned on the timeline · check them" onHide={() => setMode(null)}>
        <DButton label="Check" onPress={() => openNotes('send')} />
      </DecisionBar>
    );
  else if (mode === 'range')
    decide = (
      <DecisionBar icon="range" title={`${fmt(range.a)} – ${fmt(range.b)} · ${range.b - range.a} s`} sub="Drag the edges to set the part" onHide={() => setMode(null)}>
        <DButton
          label="Add"
          onPress={() => {
            setMode(null);
            openNote({ t: range.a, b: range.b, kind: 'range' });
          }}
        />
      </DecisionBar>
    );
  else if (mode === 'draw')
    decide = (
      <DecisionBar
        icon="pen"
        title={`Draw on ${fmt(t)}`}
        sub={<DrawSwatches colors={DRAW_COLORS} value={drawColor} onChange={setDrawColor} />}
        onHide={() => {
          setMode(null);
          const back = pendingNote.current;
          pendingNote.current = null;
          if (back) openNote({ t: back.t, b: back.b, draft: back.draft, edit: back.edit });
        }}>
        <DButton
          label="Next"
          onPress={async () => {
            const svg = strokes.length ? strokesToSvg(strokes, drawSize.current.w, drawSize.current.h) : null;
            const pngUri = strokes.length ? await captureDrawing(drawCapture) : null;
            setMode(null);
            const back = pendingNote.current;
            pendingNote.current = null;
            openNote({ t: back?.t ?? t, b: back?.b, draft: back?.draft, edit: back?.edit, kind: 'draw', drawing: svg ? { svg, pngUri } : null });
          }}
        />
      </DecisionBar>
    );
  else if (noEditor && project.status !== 'done')
    decide = (
      <DecisionBar icon="user" title="No editor yet" sub="Invite one · they get your footage and brief" onText={inviteEditor}>
        <DButton label="Invite" onPress={inviteEditor} />
      </DecisionBar>
    );
  else if (project.asks_extra_day)
    decide = (
      <DecisionBar who={edKey} title={`${ed} asks for 1 more day`} sub={`New due ${dotDate(addDays(project.due_date, 1))}, not ${dotDate(project.due_date)}`} onHide={askNo}>
        <DButton label="Accept" onPress={askYes} />
      </DecisionBar>
    );
  else if (project.status === 'done')
    decide = (
      <DecisionBar
        who="M"
        title={`v${v} is final`}
        sub={
          payment?.status === 'released'
            ? `${centsUsd(payment.amount_cents)} sent to ${ed}`
            : payment?.status === 'paid'
              ? payment.release_error === 'editor_not_ready'
                ? `Waiting for ${ed} to set up payouts`
                : `${centsUsd(payment.amount_cents)} on its way to ${ed}`
              : `Approved · thanks to ${ed}`
        }>
        <IconButton name="dl" size={20} label="Save" color={Color.text2} width={36} onPress={() => setDownloading(true)} />
        <DButton label="Post" onPress={() => router.push(`/project/${id}/post`)} />
      </DecisionBar>
    );
  // Payments on and not paid yet: pay first (held by Duoreels until you approve). Drafts can still be sent.
  else if (needsPay && !(n && can && !hideBar))
    decide = (
      <DecisionBar who={edKey} title={`Pay ${ed} ${usd(m.total)}`} sub="Held by Duoreels until you approve" onText={pay}>
        {paying ? <ActivityIndicator color={Color.violet} /> : <DButton label="Pay" onPress={pay} />}
      </DecisionBar>
    );
  // Prototype drawBottom: no bar while you wait (the subtitle already says "Waiting on …").
  else if (hideBar || !can) decide = null;
  else if (n)
    decide = (
      <DecisionBar
        who="M"
        title={`Send ${n} note${n > 1 ? 's' : ''} to ${ed}`}
        sub={`${ed} makes v${v + 1} · ${Math.max(0, project.rounds - Math.max(project.round, 1))} round${project.rounds - Math.max(project.round, 1) === 1 ? '' : 's'} left`}
        onText={openSend}
        onHide={() => setHideBar(true)}>
        <DButton label="Send" onPress={openSend} />
      </DecisionBar>
    );
  else
    decide = (
      <DecisionBar
        who="M"
        title={v >= project.rounds ? `Last round · v${v}` : `Happy with v${v}?`}
        sub={m.free || !payment ? 'Approve to make it final' : `Approve sends ${ed} ${centsUsd(payment.amount_cents)}`}
        onText={openApprove}
        onHide={() => setHideBar(true)}>
        <DButton label="Approve" onPress={openApprove} />
      </DecisionBar>
    );

  const stageKind = !v ? 'empty' : cur?.media_kind === 'video' && videoUrl ? 'video' : 'image';

  return (
    <View style={[styles.screen, { paddingTop: full ? 0 : insets.top }]}>
      <StatusBar style="light" />

      {!full && (
        <View style={styles.topbar}>
          <IconButton name="back" label="Back" onPress={() => router.back()} />
          <Pressable accessibilityRole="button" accessibilityLabel="Edit project" onPress={() => openSheet(<EditProjectSheet projectId={id} />)} style={styles.tt}>
            <Text style={styles.ttTitle} numberOfLines={1}>
              {project.name}
            </Text>
            <View style={styles.ttSub}>
              <View style={styles.tinyAv}>
                <Avatar k={whoKey(project)} size={14} />
              </View>
              <Text style={styles.ttSubText} numberOfLines={1}>
                {reviewSubtitle(project)}
              </Text>
            </View>
          </Pressable>
          <IconButton name="dl" size={22} label={`Download v${v}`} onPress={() => v && setDownloading(true)} style={!v && { opacity: 0.3 }} />
          <IconButton
            name="more"
            label="Project details"
            onPress={() =>
              openSheet(
                <DetailsSheet
                  projectId={id}
                  onVersions={() =>
                    openSheet(
                      <VersionsSheet
                        projectId={id}
                        viewing={cur?.number}
                        onOpen={(num) => {
                          closeSheet();
                          setViewNum(num === v ? null : num);
                        }}
                        onCompare={() => {
                          closeSheet();
                          setTimeout(toggleCompare, 450);
                        }}
                      />,
                    )
                  }
                  onMore={() => openSheet(<ProjectSheet project={project} actions={{ close: closeSheet, open: openSheet, toast, update, removeLater }} />)}
                  demo={{
                    upload: () => demo.upload(project),
                    ask: () => demo.ask(project),
                  }}
                />,
              )
            }
          />
        </View>
      )}

      {/* video */}
      <View style={styles.player}>
        <View
          style={styles.stageWrap}
          onLayout={(e) => {
            setStageW(Math.min(e.nativeEvent.layout.width, (e.nativeEvent.layout.height * 9) / 16) || 1);
          }}
        >
          <Stage kind={stageKind} videoUrl={videoUrl} picture={picture} duration={dur} clock={clock} onTime={onTime} onEnd={onEnd} editorName={ed}>
            {drawingHere?.drawing_path ? (
              <DrawingImage path={drawingHere.drawing_path} />
            ) : drawingHere?.drawing_svg ? (
              <DrawingOverlay svg={drawingHere.drawing_svg} />
            ) : null}
            {/* Tap the video: pin a note at this moment (your turn), or play/pause. */}
            {v > 0 && mode !== 'draw' && !cmp && (
              <Pressable
                accessibilityLabel={can ? 'Add a note here' : 'Play or pause'}
                style={StyleSheet.absoluteFill}
                onLayout={(e) => (stageSize.current = { w: e.nativeEvent.layout.width || 1, h: e.nativeEvent.layout.height || 1 })}
                onPress={(e) => {
                  if (!can) {
                    playpause();
                    return;
                  }
                  const sx = Math.round(Math.min(100, Math.max(0, (e.nativeEvent.locationX / stageSize.current.w) * 100)));
                  const sy = Math.round(Math.min(100, Math.max(0, (e.nativeEvent.locationY / stageSize.current.h) * 100)));
                  openNote({ t, spot: { x: sx, y: sy } });
                }}
              />
            )}
            {!clock.playing && mode !== 'draw' && !cmp && frameNotes.length > 0 && (
              <FrameNotes notes={frameNotes} hasDrawing={!!(drawingHere?.drawing_path || drawingHere?.drawing_svg)} onOpen={(n) => openNotes(n.status === 'draft' ? 'send' : 'all', n.id)} />
            )}
            {v > 0 && !clock.playing && mode !== 'draw' && !cmp && (
              <Pressable accessibilityRole="button" accessibilityLabel="Play" onPress={playpause} style={styles.pbtn}>
                <Icon name="play" size={30} />
              </Pressable>
            )}
            {mode === 'draw' && <DrawLayer tool={tool} color={drawColor} strokes={strokes} onStrokes={setStrokes} onSize={(w, h) => (drawSize.current = { w, h })} captureTarget={drawCapture} />}
            {cmp && (
              <View style={StyleSheet.absoluteFill} {...cmpPan.panHandlers}>
                {cmpPics.b && <Image source={cmpPics.b} style={StyleSheet.absoluteFill} contentFit="cover" />}
                <View style={[StyleSheet.absoluteFill, { width: `${split}%`, overflow: 'hidden' }]}>
                  {cmpPics.a && (
                    <Image
                      source={cmpPics.a}
                      style={{
                        position: 'absolute',
                        top: 0,
                        bottom: 0,
                        left: 0,
                        width: stageW,
                      }}
                      contentFit="cover"
                    />
                  )}
                </View>
                <View style={[styles.cmpDiv, { left: `${split}%` }]}>
                  <View style={styles.cmpKnob}>
                    <Text style={styles.cmpKnobText}>‹ ›</Text>
                  </View>
                </View>
                <Tag label={`v${v - 1}`} tone="glass" height={24} style={{ position: 'absolute', top: 10, left: 10 }} />
                <Tag label={`v${v}`} tone="glass" height={24} style={{ position: 'absolute', top: 10, right: 10 }} />
              </View>
            )}
          </Stage>
        </View>
      </View>

      {/* time row */}
      <View style={styles.timerow}>
        <Text style={styles.time}>
          {fmt(t)} / {fmt(dur)}
        </Text>
        <View style={styles.flex} />
        <IconButton name={clock.playing ? 'pause' : 'play'} label="Play" onPress={() => v && playpause()} style={!v && { opacity: 0.3 }} />
        <Pressable
          accessibilityRole="button"
          onPress={() =>
            v &&
            openSheet(
              <VersionsSheet
                projectId={id}
                viewing={cur?.number}
                onOpen={(num) => {
                  closeSheet();
                  setViewNum(num === v ? null : num);
                }}
                onCompare={() => {
                  closeSheet();
                  setTimeout(toggleCompare, 450);
                }}
              />,
            )
          }
          style={styles.vchip}
        >
          <Text style={styles.vchipText}>{v ? `v${cur?.number ?? v}` : 'No video yet'}</Text>
          {v > 0 && <Icon name="down" size={14} />}
        </Pressable>
        {v > 1 && !old && <IconButton name="compare" size={20} label="Compare" onPress={toggleCompare} />}
        {v > 0 && <IconButton name="full" size={20} label="Full screen" onPress={() => setFull((f) => !f)} />}
      </View>

      {!full && (
        <Strip
          style={styles.strip}
          duration={dur}
          t={t}
          frames={v ? { picture, videoUrl } : 'empty'}
          pins={pinList}
          onPin={onPin}
          activePin={activePin}
          ranges={rangeBars}
          range={mode === 'range' ? range : null}
          onSeek={(time) => {
            pause();
            seek(time);
          }}
          onRange={(a, b) => setRange({ a, b })}
        />
      )}

      {data.status === 'loading' && !data.versions.length && v > 0 ? (
        <View style={styles.loadingBar}>
          <ActivityIndicator color={Color.violet} />
        </View>
      ) : (
        decide
      )}

      {!full && (
        <View style={{ paddingBottom: Math.max(28, insets.bottom) }}>
          {mode === 'draw' ? (
            <DrawToolBar tool={tool} onTool={setTool} onUndo={() => setStrokes((s) => s.slice(0, -1))} />
          ) : (
            <ToolBar enabled={(k) => v > 0 && !old && (can || k === 'cover') && mode !== 'voiceWorking'} voiceOn={mode === 'voice'} notes={n} onTool={onTool} onNotes={() => openNotes('send')} />
          )}
        </View>
      )}

      {downloading && cur && <DownloadOverlay version={cur} projectName={project.name} onClose={() => setDownloading(false)} />}
      {voice.micSheet}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: Color.black,
  },
  centre: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  flex: {
    flex: 1,
    minWidth: 0,
  },
  meta: {
    fontFamily: Font.regular,
    fontSize: 14,
    lineHeight: 20,
    color: Color.meta,
  },
  topbar: {
    height: 54,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingLeft: 6,
    paddingRight: 10,
  },
  tt: {
    flex: 1,
    minWidth: 0,
  },
  ttTitle: {
    fontFamily: Font.semibold,
    fontSize: 17,
    lineHeight: 22,
    color: Color.white,
  },
  ttSub: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 1,
  },
  tinyAv: {
    width: 14,
    height: 14,
    overflow: 'hidden',
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ttSubText: {
    flex: 1,
    fontFamily: Font.regular,
    fontSize: 14,
    lineHeight: 18,
    color: Color.meta,
  },
  player: {
    flex: 1,
    minHeight: 0,
    paddingVertical: 4,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Color.black,
  },
  stageWrap: {
    flex: 1,
    alignSelf: 'stretch',
    alignItems: 'center',
  },
  pbtn: {
    position: 'absolute',
    left: '50%',
    top: '50%',
    width: 56,
    height: 56,
    marginLeft: -28,
    marginTop: -28,
    borderRadius: 28,
    backgroundColor: 'rgba(0,0,0,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cmpDiv: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: 2,
    marginLeft: -1,
    backgroundColor: Color.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cmpKnob: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: Color.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cmpKnobText: {
    fontFamily: Font.bold,
    fontSize: 14,
    lineHeight: 18,
    color: Color.black,
  },
  vlabel: {
    position: 'absolute',
    top: 10,
    paddingVertical: 3,
    paddingHorizontal: 8,
    borderRadius: 6,
    overflow: 'hidden',
    backgroundColor: 'rgba(0,0,0,0.6)',
    fontFamily: Font.semibold,
    fontSize: 14,
    lineHeight: 18,
    color: Color.white,
  },
  timerow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingTop: 6,
    paddingLeft: 16,
    paddingRight: 12,
  },
  time: {
    width: 96,
    fontFamily: Font.mono,
    fontSize: 13,
    lineHeight: 18,
    color: Color.white,
  },
  vchip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    height: 30,
    paddingHorizontal: 10,
    borderRadius: 8,
    backgroundColor: Color.control,
  },
  vchipText: {
    fontFamily: Font.semibold,
    fontSize: 14,
    lineHeight: 18,
    color: Color.white,
  },
  strip: {
    marginTop: 22,
    marginBottom: 8,
    marginHorizontal: 12,
  },
  loadingBar: {
    minHeight: 68,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
