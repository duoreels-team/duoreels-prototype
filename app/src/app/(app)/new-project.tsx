/**
 * New project (prototype V.newproject + np* / voiceBrief / aiBrief / pickEditor / sendInvite).
 *
 * The project is created as a draft the moment you add something, so clips can
 * upload into "project-files/<project id>/…" right away. "Send invite" turns the
 * draft into a real project; closing with ✕ throws the draft away.
 */
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { router, useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as VideoThumbnails from 'expo-video-thumbnails';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View, type TextInputInstance } from 'react-native';
import Animated, { Easing, Keyframe, useAnimatedStyle, useSharedValue, withRepeat, withSequence, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Avatar, BigButton, Chip, IconButton } from '@/components/brand/bits';
import { NewTypeSheet } from '@/components/new-project/new-type-sheet';
import { Icon } from '@/components/brand/icons';
import { UploadBar } from '@/components/brand/upload-bar';
import { NumStepper } from '@/components/brand/num-stepper';
import { transcribeClip, transcribePath, useVoiceRecorder } from '@/lib/voice';
import { InviteSheet, NO_PICK, PickEditorSheet, editorFullName, typedWho } from '@/components/new-project/sheets';
import { FirstCutSheet, PaymentSheet, paymentLabel } from '@/components/new-project/terms-sheets';
import { Color, Font, Space } from '@/constants/brand';
import { DUOREELS_FEE_PCT, usePaymentsEnabled } from '@/lib/payments';
import { defaultFirstCut, firstCutLabel, isoDay } from '@/lib/dates';
import { isRealKey, person } from '@/lib/people';
import { mmss } from '@/lib/projects';
import { onUserChange } from '@/lib/reset-caches';
import { AI_FAIL, aiCall } from '@/lib/ai';
import { linkSource as linkSourceOf, SMALLER_VIDEO } from '@/lib/project-files';
import { fetchTemplates } from '@/lib/templates';
import { UseTemplateSheet } from '@/components/templates/template-sheet';
import { SAMPLE_IMAGES } from '@/lib/sample-images';
import { MAX_UPLOAD_BYTES, removeFiles, safeFileName, tooBigLine, uploadWithProgress, UploadError, type UploadTask } from '@/lib/storage';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/providers/auth-provider';
import { useOverlay } from '@/providers/overlay-provider';
import { useProjects } from '@/providers/projects-provider';

const TYPES = ['Vlog', 'Food', 'Talking head', 'Product', 'Travel'];

type Clip = {
  key: string;
  name: string;
  meta: string;
  thumb: string | number | null; // local uri, or a bundled photo for links
  percent: number;
  state: 'up' | 'done' | 'error';
  footageId?: string;
  paths: string[];
  task?: UploadTask;
};

/** A reference: a photo / video from your phone (thumb), or a link to a post (TikTok, Instagram…). */
type Ref = { key: string; thumb?: string; link?: string; source?: string; paths: string[]; footageId?: string };

/* The clip list sheet reads the clips live (they keep uploading while it's open). */
let clipSnap: Clip[] = [];
onUserChange(() => {
  clipSnap = [];
});
const clipListeners = new Set<() => void>();
function publishClips(list: Clip[]) {
  clipSnap = list;
  clipListeners.forEach((l) => l());
}
function useLiveClips() {
  return useSyncExternalStore(
    (l) => {
      clipListeners.add(l);
      return () => clipListeners.delete(l);
    },
    () => clipSnap,
  );
}

const clipSrc = (c: Clip) => (c.thumb === null ? null : typeof c.thumb === 'string' ? { uri: c.thumb } : c.thumb);

/** prototype clipList: every clip with its progress; ✕ removes it. */
function ClipListSheet({ onRemove }: { onRemove: (c: Clip) => void }) {
  const clips = useLiveClips();
  return (
    <View>
      <Text style={[styles.t20, { marginTop: 4, marginBottom: 12 }]}>Footage · {clips.length}</Text>
      <View style={styles.sheetList}>
        {clips.map((c, i) => (
          <View key={c.key} style={[styles.row, i > 0 && styles.rowLine]}>
            <View style={[styles.clipThumb, { width: 36, height: 48 }]}>{clipSrc(c) && <Image source={clipSrc(c)!} style={StyleSheet.absoluteFill} contentFit="cover" />}</View>
            <View style={styles.flex}>
              <Text style={styles.lab} numberOfLines={1}>
                {c.name}
              </Text>
              <Text style={styles.meta} numberOfLines={1}>
                {c.state === 'up' ? `Uploading · ${c.percent}%` : c.meta}
              </Text>
            </View>
            <IconButton name="close" label="Remove" size={18} color={Color.text2} onPress={() => onRemove(c)} />
          </View>
        ))}
        {!clips.length && <Text style={[styles.meta, { padding: 14 }]}>No clips yet · footage you add shows up here</Text>}
      </View>
      <View style={{ height: 12 }} />
    </View>
  );
}

const clipIn = new Keyframe({
  0: { opacity: 0, transform: [{ translateY: 20 }] },
  100: { opacity: 1, transform: [{ translateY: 0 }], easing: Easing.bezier(0.2, 0.8, 0.2, 1) },
}).duration(250);

/** A short unique id for clips and references on this screen. */
function newKey(prefix: string) {
  return `${prefix}${Date.now()}${Math.random().toString(36).slice(2, 5)}`;
}


function sizeMB(bytes?: number | null) {
  if (!bytes) return null;
  return `${Math.max(1, Math.round(bytes / 1_000_000))} MB`;
}

function linkSource(v: string) {
  return v.includes('dropbox')
    ? 'Dropbox'
    : v.includes('icloud')
      ? 'iCloud Drive'
      : v.includes('we.tl') || v.includes('wetransfer')
        ? 'WeTransfer'
        : v.includes('f.io') || v.includes('frame.io')
          ? 'Frame.io'
          : v.includes('drive.google')
            ? 'Google Drive'
            : 'Link';
}

async function videoThumb(uri: string) {
  try {
    return (await VideoThumbnails.getThumbnailAsync(uri, { time: 0, quality: 0.6 })).uri;
  } catch {
    return null;
  }
}

export default function NewProjectScreen() {
  const insets = useSafeAreaInsets();
  // Real payments (023) hold the whole price until approval, so there's no split to choose.
  const payOn = usePaymentsEnabled();
  const params = useLocalSearchParams<{ editor?: string }>();
  const { session, profile, reloadProfile } = useAuth();
  const demo = profile?.is_demo === true;
  const { projects, reload } = useProjects();
  const { openSheet, closeSheet, toast } = useOverlay();

  const defaultName = useMemo(() => {
    let k = 1;
    while (projects.some((p) => p.name === `Project ${k}`)) k++;
    return `Project ${k}`;
    // Only when the screen opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [name, setName] = useState(defaultName);
  const [type, setType] = useState('Vlog');
  const myTypes = profile?.my_types ?? [];
  // Types added on this screen (shown before the profile has them).
  const [newTypes, setNewTypes] = useState<string[]>([]);
  const typeChips = [...myTypes, ...newTypes.filter((t) => !myTypes.includes(t))];
  const [brief, setBrief] = useState('');
  // Nobody is your editor until you choose (020): someone you worked with or saved, a real
  // editor from the Marketplace, an invite by email or @username, or "Decide later" ('E').
  // Never yourself.
  const [editor, setEditor] = useState(() => {
    const k = params.editor;
    if (k && isRealKey(k) && k !== session?.user.id) return k;
    if (demo && k && /^[A-Z]$/.test(k)) return k;
    return NO_PICK;
  });
  // Back from Find an editor › Choose: that editor is picked.
  useEffect(() => {
    const k = params.editor;
    if (k && k !== session?.user.id && (isRealKey(k) || (demo && /^[A-Z]$/.test(k)))) setEditor(k);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when a new pick comes back
  }, [params.editor]);
  const unpicked = editor === NO_PICK;
  const typed = typedWho(editor);
  const noEditor = editor === 'E' || unpicked;
  /** What goes in editor_keys: a real or sample editor, else 'E' (no editor yet). */
  const editorKey = unpicked || typed !== null ? 'E' : editor;
  // Real editors I've had on my other projects (offered first in "Who edits?").
  const uid = session?.user.id;
  const past = useMemo(() => [...new Set(projects.filter((p) => p.owner_id === uid).flatMap((p) => p.editor_keys.filter((k) => isRealKey(k) && k !== uid)))], [projects, uid]);
  const [price, setPrice] = useState(75);
  const [rounds, setRounds] = useState(3);
  const [firstCut, setFirstCut] = useState(defaultFirstCut);
  const [upfront, setUpfront] = useState(50);
  const [refs, setRefs] = useState<Ref[]>([]);
  const [clips, setClips] = useState<Clip[]>([]);
  // Keep the clip list sheet in step with the uploads.
  useEffect(() => publishClips(clips), [clips]);
  const [link, setLink] = useState('');
  const [briefVoice, setBriefVoice] = useState<'idle' | 'hearing' | 'notHeard'>('idle');
  const [briefBusy, setBriefBusy] = useState(false);
  const [sending, setSending] = useState(false);

  const draftId = useRef<Promise<string> | null>(null);
  const sent = useRef(false);
  const inviteMade = useRef(false);
  const linkInput = useRef<TextInputInstance>(null);
  const mic = useVoiceRecorder({ live: true });
  const listening = mic.recording;

  const ed = typed ?? (noEditor ? 'your editor' : person(editor).name);
  const okFoot = clips.length > 0;

  /* ---------- the draft project in Supabase ---------- */

  function ensureDraft() {
    if (!draftId.current) {
      draftId.current = (async () => {
        const { data, error } = await supabase
          .from('projects')
          .insert({ name: name.trim() || 'Project 1', type, is_draft: true, editor_keys: [editorKey], rounds, price })
          .select('id')
          .single();
        if (error || !data) {
          draftId.current = null;
          throw error ?? new Error('No draft');
        }
        return data.id as string;
      })();
    }
    return draftId.current;
  }

  // ✕ without sending: throw the draft (and its files) away.
  useEffect(() => {
    return () => {
      if (sent.current || !draftId.current) return;
      draftId.current
        .then(async (id) => {
          const { data } = await supabase.from('footage').select('file_path, thumb_path').eq('project_id', id);
          await removeFiles((data ?? []).flatMap((f) => [f.file_path, f.thumb_path]));
          await supabase.from('projects').delete().eq('id', id);
        })
        .catch(() => {});
    };
  }, []);

  const patchClip = (key: string, fields: Partial<Clip>) => setClips((list) => list.map((c) => (c.key === key ? { ...c, ...fields } : c)));

  /* ---------- Upload from this phone (npUpload) ---------- */

  async function npUpload() {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['videos', 'images'],
      allowsMultipleSelection: true,
      quality: 1,
      // Re-encode on the phone first (before this, a 30 s iPhone clip was already over 50 MB).
      videoExportPreset: SMALLER_VIDEO,
    });
    if (result.canceled) return;

    for (const asset of result.assets) {
      const key = newKey('c');
      const isVideo = asset.type === 'video';
      const fileName = asset.fileName ?? `${isVideo ? 'VIDEO' : 'IMG'}_${key.slice(-6)}.${isVideo ? 'MOV' : 'JPG'}`;
      const mimeType = asset.mimeType ?? (isVideo ? 'video/quicktime' : 'image/jpeg');
      const size = sizeMB(asset.fileSize);
      const meta = [isVideo && asset.duration ? mmss(asset.duration / 1000) : null, size, 'from phone'].filter(Boolean).join(' · ');

      if (asset.fileSize && asset.fileSize > MAX_UPLOAD_BYTES) {
        // Too big for the plan: say so with its size, don't upload.
        setClips((list) => [...list, { key, name: fileName, meta: tooBigLine(asset.fileSize), thumb: isVideo ? null : asset.uri, percent: 0, state: 'error', paths: [] }]);
        continue;
      }
      setClips((list) => [...list, { key, name: fileName, meta, thumb: isVideo ? null : asset.uri, percent: 0, state: 'up', paths: [] }]);
      startClipUpload({ key, asset, fileName, mimeType, meta, isVideo });
    }
  }

  async function startClipUpload(o: { key: string; asset: ImagePicker.ImagePickerAsset; fileName: string; mimeType: string; meta: string; isVideo: boolean }) {
    let thumbUri: string | null = o.isVideo ? null : o.asset.uri;
    if (o.isVideo) {
      thumbUri = await videoThumb(o.asset.uri);
      patchClip(o.key, { thumb: thumbUri });
    }
    try {
      const pid = await ensureDraft();
      const path = `${pid}/footage/${Date.now()}-${safeFileName(o.fileName)}`;
      const task = uploadWithProgress({ path, uri: o.asset.uri, name: o.fileName, mimeType: o.mimeType, onProgress: (percent) => patchClip(o.key, { percent }) });
      patchClip(o.key, { task, paths: [path] });
      await task.done;

      let thumbPath: string | null = o.isVideo ? null : path;
      if (o.isVideo && thumbUri) {
        thumbPath = `${pid}/thumbs/${Date.now()}.jpg`;
        await uploadWithProgress({ path: thumbPath, uri: thumbUri, name: 'thumb.jpg', mimeType: 'image/jpeg' }).done.catch(() => (thumbPath = null));
      }

      const { data, error } = await supabase
        .from('footage')
        .insert({
          project_id: pid,
          title: o.fileName,
          file_path: path,
          kind: 'clip',
          size_bytes: o.asset.fileSize ?? null,
          duration_seconds: o.asset.duration ? o.asset.duration / 1000 : null,
          mime_type: o.mimeType,
          thumb_path: thumbPath,
          added_by: session?.user.id,
        })
        .select('id')
        .single();
      if (error) throw error;
      patchClip(o.key, { state: 'done', percent: 100, footageId: data.id, paths: [path, thumbPath].filter(Boolean) as string[], task: undefined });
    } catch (e) {
      if (e instanceof UploadError && e.message === 'Cancelled') return;
      console.warn('[new project] upload failed', o.fileName, o.asset.fileSize, e instanceof Error ? e.message : e);
      const tooBig = e instanceof UploadError && e.tooBig;
      patchClip(o.key, {
        state: 'error',
        task: undefined,
        meta: tooBig ? (e as UploadError).message : "Couldn't upload · check your connection",
      });
    }
  }

  /* ---------- ✕ on a clip (npDelClip) ---------- */

  async function npDelClip(clip: Clip) {
    clip.task?.cancel();
    setClips((list) => list.filter((c) => c.key !== clip.key));
    if (clip.footageId) await supabase.from('footage').delete().eq('id', clip.footageId);
    await removeFiles(clip.paths.filter((p) => !p.startsWith('sample:')));
  }

  /* ---------- Or paste a link (npPaste) ---------- */

  async function npPaste() {
    const v = link.trim();
    if (!v) {
      linkInput.current?.focus();
      return;
    }
    const url = /^https?:\/\//i.test(v) ? v : `https://${v}`;
    const d = linkSource(url);
    const key = newKey('c');
    setClips((list) => [...list, { key, name: `${d} folder`, meta: `from ${d}`, thumb: SAMPLE_IMAGES.s23, percent: 0, state: 'up', paths: [] }]);
    setLink('');
    patchClip(key, { percent: 30 });
    try {
      const pid = await ensureDraft();
      patchClip(key, { percent: 70 });
      const { data, error } = await supabase
        .from('footage')
        .insert({ project_id: pid, title: `${d} folder`, link_url: url, kind: 'clip', added_by: session?.user.id })
        .select('id')
        .single();
      if (error) throw error;
      patchClip(key, { state: 'done', percent: 100, footageId: data.id });
    } catch {
      patchClip(key, { state: 'error', meta: "Couldn't save the link · check your connection" });
    }
  }

  /* ---------- References (npRef) ---------- */

  /** + Add: a post you like (paste its link) or something from Photos. */
  function addRefSheet() {
    openSheet(
      <RefSheet
        onPhotos={() => {
          closeSheet();
          setTimeout(npRef, 420);
        }}
        onLink={(url) => {
          closeSheet();
          addRefLink(url);
        }}
      />,
    );
  }

  function addRefLink(url: string) {
    const key = newKey('r');
    const source = linkSourceOf(url);
    setRefs((list) => [...list, { key, link: url, source, paths: [] }]);
    (async () => {
      const pid = await ensureDraft();
      const { data, error } = await supabase
        .from('footage')
        .insert({ project_id: pid, title: `${source} post`, link_url: url, kind: 'reference', added_by: session?.user.id })
        .select('id')
        .single();
      if (error) throw error;
      setRefs((list) => list.map((r) => (r.key === key ? { ...r, footageId: data.id } : r)));
    })().catch(() => {
      setRefs((list) => list.filter((r) => r.key !== key));
      toast("Couldn't add that link. Try again.", undefined, false);
    });
  }

  async function npRef() {
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images', 'videos'], allowsMultipleSelection: true, quality: 0.9, videoExportPreset: SMALLER_VIDEO });
    if (result.canceled) return;
    for (const asset of result.assets) {
      const key = newKey('r');
      const isVideo = asset.type === 'video';
      const thumb = isVideo ? await videoThumb(asset.uri) : asset.uri;
      if (!thumb) continue;
      setRefs((list) => [...list, { key, thumb, paths: [] }]);
      (async () => {
        const pid = await ensureDraft();
        const fileName = asset.fileName ?? `${key}.${isVideo ? 'mov' : 'jpg'}`;
        const mimeType = asset.mimeType ?? (isVideo ? 'video/quicktime' : 'image/jpeg');
        const path = `${pid}/references/${Date.now()}-${safeFileName(fileName)}`;
        await uploadWithProgress({ path, uri: asset.uri, name: fileName, mimeType }).done;
        const { data, error } = await supabase
          .from('footage')
          .insert({ project_id: pid, title: fileName, file_path: path, kind: 'reference', mime_type: mimeType, size_bytes: asset.fileSize ?? null, added_by: session?.user.id })
          .select('id')
          .single();
        if (error) throw error;
        setRefs((list) => list.map((r) => (r.key === key ? { ...r, paths: [path], footageId: data.id } : r)));
      })().catch(() => {
        setRefs((list) => list.filter((r) => r.key !== key));
        toast("Couldn't add that reference. Try again.", undefined);
      });
    }
  }

  /* ---------- Brief: AI (aiBrief) and voice (voiceBrief) ---------- */

  /**
   * ✨ on the brief (Groq, through the "write" function; 1 credit, given back if it fails).
   * With words (typed or spoken): the same points, organised and short, in the same language.
   * Empty: a starting draft from the name, type and how many clips / references there are.
   * Undo in the toast puts your own words back. Never throws, never leaves the screen.
   */
  async function aiBrief() {
    if (briefBusy || listening || briefVoice === 'hearing') return;
    const before = brief;
    setBriefBusy(true);
    try {
      const r = await aiCall<{ brief: string; draft: boolean }>('brief', {
        text: before.trim(),
        name: name.trim() || defaultName,
        type,
        refs: refs.length,
        clips: clips.length,
      });
      if (!r.data || typeof r.data.brief !== 'string' || !r.data.brief.trim()) {
        toast(AI_FAIL[r.fail ?? 'bad'], undefined, false);
        return;
      }
      setBrief(r.data.brief);
      reloadProfile();
      toast(
        r.data.draft ? 'Draft brief · make it yours' : 'Brief tidied · your points, clearer',
        () => setBrief(before),
        true,
        5000,
      );
    } catch (e) {
      console.warn('[ai] brief failed', e);
      toast(AI_FAIL.busy, undefined, false);
    } finally {
      setBriefBusy(false);
    }
  }

  async function voiceBrief() {
    if (briefVoice === 'hearing') return;
    if (!listening) {
      setBriefVoice('idle');
      await mic.start();
      // prototype: the mic turns violet and a notice says it's listening; tap the mic again to stop
      toast('Listening… tap the mic again when you’re done', undefined, false);
      return;
    }
    // Second tap: stop, keep the recording with the project, turn it into the brief text.
    const clip = await mic.stop();
    if (!clip) {
      setBriefVoice('notHeard');
      return;
    }
    setBriefVoice('hearing');
    let pid: string;
    try {
      pid = await ensureDraft();
    } catch {
      setBriefVoice('notHeard');
      return;
    }
    const { path, segments } = await transcribeClip(clip.uri, `${pid}/voice`);
    if (path) await supabase.from('projects').update({ brief_audio_path: path }).eq('id', pid);
    briefFinal(segments, () => retryBrief(clip.uri, pid, path));
  }

  /** The full transcription replaces the live words and goes into the brief field (white). */
  function briefFinal(segments: { text: string }[] | null, retry: () => void) {
    mic.clearLive();
    if (segments === null) {
      setBriefVoice('idle');
      toast('Couldn’t turn this into text · tap to try again', retry, false, 8000, 'Try again');
      return;
    }
    const said = segments.map((x) => x.text.trim()).join(' ').trim();
    if (!said) {
      setBriefVoice('notHeard');
      return;
    }
    // Into the brief field, where you can edit it.
    setBrief((prev) => (prev.trim() ? `${prev.trim()} ${said}` : said));
    setBriefVoice('idle');
  }

  async function retryBrief(uri: string, pid: string, path: string | null) {
    setBriefVoice('hearing');
    if (path) {
      briefFinal(await transcribePath(path), () => retryBrief(uri, pid, path));
      return;
    }
    const again = await transcribeClip(uri, `${pid}/voice`);
    if (again.path) await supabase.from('projects').update({ brief_audio_path: again.path }).eq('id', pid);
    briefFinal(again.segments, () => retryBrief(uri, pid, again.path));
  }

  /* ---------- Who edits? (pickEditor / setEd / shareLink) ---------- */

  function pickEditor() {
    openSheet(
      <PickEditorSheet
        selected={editor}
        past={past}
        onPick={(k) => {
          setEditor(k);
          closeSheet();
        }}
        onShareLink={async () => {
          closeSheet();
          try {
            const pid = await ensureDraft();
            const { data, error } = await supabase
              .from('invites')
              .insert({ project_id: pid, editor_key: editorKey, invited_by: session?.user.id, status: 'pending' })
              .select('code')
              .single();
            if (error) throw error;
            inviteMade.current = true;
            openSheet(<InviteSheet editorName={ed} projectName={name} code={data.code} onDone={closeSheet} onCopied={() => toast('Link copied')} />);
          } catch {
            toast("Couldn't make the link · check your connection", undefined);
          }
        }}
        onMarketplace={() => {
          closeSheet();
          router.push('/pick-editor');
        }}
      />,
    );
  }

  /* ---------- + New type (prototype npNewType / npNewTypeAdd) ---------- */

  function newType() {
    openSheet(
      <NewTypeSheet
        onAdd={async (v) => {
          closeSheet();
          // Show it as a selected chip straight away; the project is saved with it ("type").
          if (!TYPES.includes(v) && !typeChips.includes(v)) setNewTypes((l) => [...l, v]);
          setType(v);
          // Keep it on your profile for next time. Never throws to the screen.
          if (!TYPES.includes(v) && !myTypes.includes(v) && session) {
            try {
              const { error } = await supabase.from('profiles').update({ my_types: [...myTypes, v] }).eq('id', session.user.id);
              if (error) throw error;
              await reloadProfile();
            } catch (e) {
              console.warn('[new type] could not save on profile:', e);
            }
          }
        }}
      />,
    );
  }

  /* ---------- Use a template (NEW) ---------- */

  async function useTemplate() {
    const { list } = await fetchTemplates();
    openSheet(
      <UseTemplateSheet
        list={list}
        onPick={(tpl) => {
          closeSheet();
          setBrief(tpl.brief);
          if (TYPES.includes(tpl.type)) setType(tpl.type);
        }}
        onManage={() => {
          closeSheet();
          router.push('/templates');
        }}
      />,
    );
  }

  /* ---------- First cut + Payment ---------- */

  // If the draft already exists, save straight away; otherwise it's saved with "Send invite".
  async function saveOnDraft(fields: Record<string, unknown>) {
    if (!draftId.current) return;
    try {
      const pid = await draftId.current;
      await supabase.from('projects').update(fields).eq('id', pid);
    } catch {
      // Saved again on Send invite.
    }
  }

  function openFirstCut() {
    openSheet(
      <FirstCutSheet
        initial={firstCut}
        onDone={(d) => {
          setFirstCut(d);
          closeSheet();
          saveOnDraft({ first_cut_at: d.toISOString(), due_date: isoDay(d) });
        }}
      />,
    );
  }

  function openPayment() {
    openSheet(
      <PaymentSheet
        price={price}
        initial={upfront}
        onDone={(up) => {
          setUpfront(up);
          closeSheet();
          saveOnDraft({ upfront_percent: up });
        }}
      />,
    );
  }

  /* ---------- Send invite (sendInvite) ---------- */

  async function sendInvite() {
    if (unpicked) {
      toast('Choose an editor first · or pick Decide later');
      pickEditor();
      return;
    }
    if (!clips.length) {
      toast('Add your footage first');
      return;
    }
    setSending(true);
    try {
      const pid = await ensureDraft();
      // Invite by email or @username first: if the server says no (that's you, no such
      // @username), nothing is created yet and you can fix it.
      let invitedName: string | null = null;
      if (typed !== null) {
        const inv = await supabase.rpc('invite_editor', { p_project: pid, p_who: typed });
        if (inv.error) {
          setSending(false);
          toast(/own editor|username|email|taking work|That is you/i.test(inv.error.message) ? inv.error.message : "Couldn't send the invite · check your connection", undefined);
          return;
        }
        invitedName = (inv.data as { name?: string } | null)?.name ?? typed;
      }
      const firstClip = await supabase
        .from('footage')
        .select('thumb_path')
        .eq('project_id', pid)
        .eq('kind', 'clip')
        .not('thumb_path', 'is', null)
        .order('created_at')
        .limit(1)
        .maybeSingle();
      const { error } = await supabase
        .from('projects')
        .update({
          name: name.trim() || 'Project 1',
          type,
          brief: brief.trim() || null,
          is_draft: false,
          status: 'in_progress',
          round: 1,
          rounds,
          current_version: 0,
          turn: 'them',
          first_cut_at: firstCut.toISOString(),
          due_date: isoDay(firstCut),
          upfront_percent: upfront,
          price,
          // An email / @username invite already set the editor (or left 'E') on the server.
          ...(typed === null ? { editor_keys: [editorKey] } : {}),
          duration_seconds: 30,
          cover_image: firstClip.data?.thumb_path ?? 'sample:s23',
        })
        .eq('id', pid);
      if (error) throw error;
      if (typed !== null) {
        // sent above
      } else if (isRealKey(editor)) {
        // A real editor (017): the server emails them the invite.
        const invite = await supabase.rpc('invite_market_editor', { p_project: pid, p_editor: editor });
        if (invite.error) throw invite.error;
      } else if (!inviteMade.current && !noEditor) {
        const invite = await supabase.from('invites').insert({ project_id: pid, editor_key: editor, invited_by: session?.user.id, status: 'pending' });
        if (invite.error) throw invite.error;
      }
      sent.current = true;
      await reload();
      router.replace(`/project/${pid}`);
      setTimeout(() => toast(invitedName ? `Invite sent to ${invitedName}` : noEditor ? 'Project created · invite an editor any time' : `Invite sent to ${ed} · footage shared`), 420);
    } catch {
      setSending(false);
      toast("Couldn't send the invite · check your connection", undefined);
    }
  }

  return (
    <View style={styles.screen}>
      <StatusBar style="light" />
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView style={styles.flex} contentContainerStyle={{ paddingTop: insets.top, paddingBottom: 40 + insets.bottom }} keyboardShouldPersistTaps="handled">
          <View style={styles.topbar}>
            <IconButton name="close" label="Close" onPress={() => router.back()} />
            <Text style={styles.topTitle}>New project</Text>
          </View>

          <View style={styles.pad}>
            <TextInput
              value={name}
              onChangeText={setName}
              placeholder="Name it, e.g. Morning routine"
              placeholderTextColor={Color.meta}
              accessibilityLabel="Project name"
              selectionColor={Color.violet}
              keyboardAppearance="dark"
              style={styles.nameInput}
            />

            <Text style={styles.lbl}>FOOTAGE</Text>
            {/* prototype clipSum: one card for all clips (Uploading 3/11), tap = the list. */}
            {clips.length > 0 &&
              (() => {
                const n = clips.length;
                const up = clips.filter((c) => c.state === 'done').length;
                const failed = clips.filter((c) => c.state === 'error').length;
                const pct = Math.round(clips.reduce((a, c) => a + (c.state === 'done' ? 100 : c.percent), 0) / n);
                const busy = up + failed < n;
                return (
                  <Animated.View entering={clipIn}>
                    <Pressable accessibilityRole="button" accessibilityLabel="See your clips" onPress={() => openSheet(<ClipListSheet onRemove={npDelClip} />)} style={({ pressed }) => [styles.clip, pressed && styles.pressed]}>
                      <View style={styles.cstack}>
                        {clips.slice(0, 3).map((c, i) => (
                          <View key={c.key} style={[styles.cstackItem, { left: i * 12, zIndex: 3 - i }]}>
                            {clipSrc(c) && <Image source={clipSrc(c)!} style={StyleSheet.absoluteFill} contentFit="cover" />}
                          </View>
                        ))}
                      </View>
                      <View style={styles.flex}>
                        <Text style={styles.lab}>{busy ? `Uploading ${up}/${n}` : `${up} clip${up === 1 ? '' : 's'} uploaded${failed ? ` · ${failed} failed` : ''}`}</Text>
                        <Text style={styles.meta}>{busy ? `${pct}% · keep the app open` : 'Tap to see or remove clips'}</Text>
                        <UploadBar percent={pct} uploading={busy} />
                      </View>
                      <Icon name="chev" size={18} />
                    </Pressable>
                  </Animated.View>
                );
              })()}

            <Pressable accessibilityRole="button" onPress={npUpload} style={({ pressed }) => [styles.upl, pressed && styles.pressed]}>
              <Icon name="up" size={22} strokeWidth={2} />
              <View>
                <Text style={styles.lab}>Upload from this phone</Text>
                <Text style={styles.meta}>Videos and photos from your camera roll</Text>
              </View>
            </Pressable>

            <View style={styles.plink}>
              <Icon name="link" size={18} color={Color.text2} />
              <TextInput
                ref={linkInput}
                value={link}
                onChangeText={setLink}
                placeholder="Or paste a link"
                placeholderTextColor={Color.meta}
                accessibilityLabel="Paste a link to your clips"
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="url"
                returnKeyType="done"
                onSubmitEditing={npPaste}
                selectionColor={Color.violet}
                keyboardAppearance="dark"
                style={styles.plinkInput}
              />
              <Pressable accessibilityRole="button" onPress={npPaste} hitSlop={6} style={styles.plinkBtn}>
                <Text style={[styles.lab, { color: Color.violet }]}>Add</Text>
              </Pressable>
            </View>

            <Text style={styles.lbl}>TYPE · USED BY FILTER</Text>
            <View style={styles.chips}>
              {[...TYPES, ...typeChips].map((t) => (
                <Chip key={t} label={t} on={type === t} onPress={() => setType(t)} />
              ))}
              <Chip label="+ New type" onPress={newType} />
            </View>

            <Text style={styles.lbl}>THE BRIEF</Text>
            <View>
              <Pulse on={briefBusy}>
              <TextInput
                // While you talk, the words type into the brief itself (prototype voiceBrief).
                value={(listening || briefVoice === 'hearing') && mic.liveText ? `${brief.trim()}${brief.trim() ? ' ' : ''}${mic.liveText}` : brief}
                onChangeText={setBrief}
                editable={!listening && briefVoice !== 'hearing' && !briefBusy}
                multiline
                placeholder="What should it feel like? Length, pace, music, captions…"
                placeholderTextColor={Color.meta}
                accessibilityLabel="The brief"
                selectionColor={Color.violet}
                keyboardAppearance="dark"
                style={styles.briefInput}
              />
              </Pulse>
              <View style={styles.briefTools}>
                <IconButton
                  name="mic"
                  label={listening ? 'Stop and use this' : 'Speak your brief'}
                  size={18}
                  width={34}
                  color={listening ? Color.violet : Color.white}
                  onPress={voiceBrief}
                  style={{ height: 34 }}
                />
                <IconButton name="spark" label="Write with AI" size={18} width={34} color={Color.violet} onPress={aiBrief} style={{ height: 34, opacity: briefBusy ? 0.5 : 1 }} />
              </View>
            </View>
            {briefVoice === 'hearing' && (
              <View style={styles.voiceLine}>
                <ActivityIndicator size="small" color={Color.violet} />
                <Text style={styles.meta}>Turning your voice into text…</Text>
              </View>
            )}
            {briefVoice === 'notHeard' && !listening && (
              <Pressable accessibilityRole="button" onPress={voiceBrief} style={styles.voiceLine}>
                <Icon name="mic" size={16} color={Color.meta} />
                <Text style={styles.meta}>
                  Couldn&apos;t hear anything · <Text style={{ color: Color.violet }}>Try again</Text>
                </Text>
              </Pressable>
            )}
            {mic.micSheet}

            {/* NEW · fill the brief from one of your saved templates */}
            <Pressable accessibilityRole="button" onPress={useTemplate} style={({ pressed }) => [styles.templateRow, pressed && styles.rowPressed]}>
              <Icon name="doc" size={18} color={Color.text2} />
              <Text style={[styles.lab, styles.flex]}>Use a template</Text>
              <Icon name="chev" size={16} />
            </Pressable>

            <Text style={styles.lbl}>REFERENCES</Text>
            <View style={styles.refs}>
              {refs.map((r) => (
                <Animated.View key={r.key} entering={clipIn} style={styles.reel}>
                  {r.thumb ? (
                    <Image source={{ uri: r.thumb }} style={StyleSheet.absoluteFill} contentFit="cover" />
                  ) : (
                    <View style={styles.refLink}>
                      <Icon name="link" size={20} color={Color.white} />
                      <Text style={styles.refLinkText} numberOfLines={2}>
                        {r.source}
                      </Text>
                    </View>
                  )}
                </Animated.View>
              ))}
              <Pressable accessibilityRole="button" onPress={addRefSheet} style={({ pressed }) => [styles.addRef, pressed && styles.pressed]}>
                <Icon name="plus" size={20} color={Color.text2} />
                <Text style={styles.addRefText}>Add</Text>
              </Pressable>
            </View>

            <Text style={styles.lbl}>DETAILS</Text>
            <View style={styles.list}>
              <Pressable accessibilityRole="button" onPress={pickEditor} style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}>
                <Text style={[styles.rowText, styles.flex]}>Editor</Text>
                {!noEditor && typed === null && <Avatar k={editor} size={22} />}
                {typed !== null && <Icon name="mail" size={18} color={Color.text2} />}
                <Text style={[styles.lab, unpicked && { color: Color.meta }]} numberOfLines={1}>
                  {editorFullName(editor)}
                </Text>
                <Icon name="chev" size={16} />
              </Pressable>
              <View style={[styles.row, styles.rowLine]}>
                <Text style={[styles.rowText, styles.flex]}>
                  Price <Text style={styles.meta}>fair $50–150</Text>
                </Text>
                <NumStepper kind="money" step={5} value={price} onChange={setPrice} lessLabel="Lower the price" moreLabel="Raise the price" valueLabel="Price" />
              </View>
              <View style={[styles.row, styles.rowLine]}>
                <Text style={[styles.rowText, styles.flex]}>Versions</Text>
                <NumStepper kind="count" step={1} value={rounds} onChange={setRounds} lessLabel="Fewer versions" moreLabel="More versions" valueLabel="Versions" />
              </View>
              <Pressable accessibilityRole="button" onPress={openFirstCut} style={({ pressed }) => [styles.row, styles.rowLine, pressed && styles.rowPressed]}>
                <Text style={[styles.rowText, styles.flex]}>First cut</Text>
                <Text style={styles.lab}>{firstCutLabel(firstCut)}</Text>
                <Icon name="chev" size={16} />
              </Pressable>
              {price > 0 && !payOn && (
                <Pressable accessibilityRole="button" onPress={openPayment} style={({ pressed }) => [styles.row, styles.rowLine, pressed && styles.rowPressed]}>
                  <Text style={[styles.rowText, styles.flex]}>Payment</Text>
                  <Text style={styles.lab}>{paymentLabel(upfront)}</Text>
                  <Icon name="chev" size={16} />
                </Pressable>
              )}
            </View>

            <Text style={styles.fee}>{price > 0 ? (payOn ? `Service fee ${DUOREELS_FEE_PCT}% · you pay once ${ed} joins, held until you approve` : `Service fee ${DUOREELS_FEE_PCT}% · nothing is charged until ${ed} accepts`) : 'Free project · nothing to pay'}</Text>

            <BigButton label={okFoot ? (noEditor ? 'Create project' : `Send invite to ${ed}`) : 'Add footage to continue'} disabled={!okFoot} loading={sending} onPress={sendInvite} />
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

/** While the AI writes the brief: the box breathes, like Tidy up's shimmer. */
function Pulse({ on, children }: { on: boolean; children: ReactNode }) {
  const o = useSharedValue(1);
  useEffect(() => {
    o.value = on ? withRepeat(withSequence(withTiming(0.35, { duration: 550 }), withTiming(1, { duration: 550 })), -1) : withTiming(1);
  }, [on, o]);
  const style = useAnimatedStyle(() => ({ opacity: o.value }));
  return <Animated.View style={style}>{children}</Animated.View>;
}

const styles = StyleSheet.create({
  voiceLine: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, marginTop: 6 },
  screen: {
    flex: 1,
    backgroundColor: Color.black,
  },
  flex: {
    flex: 1,
    minWidth: 0,
  },
  pad: {
    paddingHorizontal: Space.screenEdge,
  },
  topbar: {
    height: 54,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingLeft: 6,
    paddingRight: 10,
  },
  topTitle: {
    fontFamily: Font.semibold,
    fontSize: 17,
    lineHeight: 22,
    color: Color.white,
  },
  nameInput: {
    fontFamily: Font.bold,
    fontSize: 24,
    color: Color.white,
    paddingVertical: 6,
    borderBottomWidth: 1.5,
    borderBottomColor: Color.control,
  },
  lbl: {
    fontFamily: Font.semibold,
    fontSize: 14,
    lineHeight: 20,
    letterSpacing: 1.4,
    color: Color.meta,
    marginTop: 20,
    marginBottom: 8,
  },
  lab: {
    fontFamily: Font.semibold,
    fontSize: 14,
    lineHeight: 20,
    color: Color.white,
  },
  meta: {
    fontFamily: Font.regular,
    fontSize: 14,
    lineHeight: 20,
    color: Color.meta,
  },
  clip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 10,
    borderRadius: 10,
    backgroundColor: Color.surface,
    marginTop: 8,
  },
  // prototype .cstack: up to three covers fanned out, each ringed in the card colour.
  cstack: { width: 64, height: 54 },
  cstackItem: { position: 'absolute', top: 0, width: 40, height: 54, borderRadius: 6, overflow: 'hidden', backgroundColor: Color.control, borderWidth: 2, borderColor: Color.surface },
  sheetList: { backgroundColor: Color.control, borderRadius: 12, overflow: 'hidden' },
  t20: { fontFamily: Font.bold, fontSize: 20, lineHeight: 24, color: Color.white },
  clipThumb: {
    width: 40,
    height: 54,
    borderRadius: 6,
    overflow: 'hidden',
    backgroundColor: Color.control,
  },
  upl: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 16,
    borderRadius: 12,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: '#3A3A42',
    backgroundColor: Color.surface,
    marginTop: 8,
  },
  pressed: {
    opacity: 0.8,
  },
  plink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    height: 48,
    marginTop: 10,
    paddingLeft: 14,
    paddingRight: 6,
    borderRadius: 12,
    backgroundColor: Color.surface,
  },
  plinkInput: {
    flex: 1,
    minWidth: 0,
    fontFamily: Font.regular,
    fontSize: 15,
    color: Color.white,
  },
  plinkBtn: {
    height: 36,
    paddingHorizontal: 12,
    borderRadius: 8,
    justifyContent: 'center',
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    height: 32,
    paddingHorizontal: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#3A3A42',
    justifyContent: 'center',
  },
  chipOn: {
    backgroundColor: Color.white,
    borderColor: Color.white,
  },
  chipText: {
    fontFamily: Font.semibold,
    fontSize: 14,
    lineHeight: 18,
    color: Color.white,
  },
  briefInput: {
    minHeight: 92,
    backgroundColor: Color.surface,
    borderRadius: 8,
    paddingHorizontal: 14,
    paddingTop: 13,
    paddingBottom: 48,
    fontFamily: Font.regular,
    fontSize: 15,
    lineHeight: 22,
    color: Color.white,
    textAlignVertical: 'top',
  },
  templateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    height: 44,
    paddingHorizontal: 14,
    marginTop: 8,
    borderRadius: 12,
    backgroundColor: Color.surface,
  },
  briefTools: {
    position: 'absolute',
    right: 10,
    bottom: 10,
    flexDirection: 'row',
    gap: 6,
  },
  refChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 },
  refs: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  reel: {
    width: 84,
    aspectRatio: 9 / 13,
    borderRadius: 8,
    overflow: 'hidden',
    backgroundColor: Color.surface,
  },
  addRef: {
    width: 84,
    aspectRatio: 9 / 13,
    borderRadius: 8,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: '#3A3A42',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  refLink: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 6, padding: 6, backgroundColor: Color.control },
  refLinkText: { fontFamily: Font.semibold, fontSize: 13, lineHeight: 16, color: Color.white, textAlign: 'center' },
  addRefText: {
    fontFamily: Font.medium,
    fontSize: 14,
    lineHeight: 18,
    color: Color.text2,
  },
  list: {
    backgroundColor: Color.surface,
    borderRadius: 12,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
  },
  rowLine: {
    borderTopWidth: 1,
    borderTopColor: '#2A2A2E',
  },
  rowPressed: {
    backgroundColor: '#26262A',
  },
  rowText: {
    fontFamily: Font.regular,
    fontSize: 15,
    lineHeight: 20,
    color: Color.white,
  },
  fee: {
    fontFamily: Font.regular,
    fontSize: 14,
    lineHeight: 20,
    color: Color.meta,
    textAlign: 'center',
    marginTop: 16,
    marginBottom: 12,
  },
});

const SOCIAL = ['TikTok', 'Instagram', 'YouTube', 'Xiaohongshu', 'Pinterest', 'X', 'Any link'];

/** Add a reference: paste the link to a post (any platform) or pick from Photos. */
function RefSheet({ onPhotos, onLink }: { onPhotos: () => void; onLink: (url: string) => void }) {
  const [text, setText] = useState('');
  const [where, setWhere] = useState<string | null>(null);
  const url = (() => {
    const t = text.trim();
    if (!t) return null;
    const u = /^https?:\/\//i.test(t) ? t : `https://${t}`;
    return /^https?:\/\/[^\s.]+\.[^\s]+$/i.test(u) ? u : null;
  })();
  return (
    <View>
      <Text style={[styles.lbl, { marginTop: 4 }]}>ADD A REFERENCE</Text>
      <Text style={[styles.meta, { marginBottom: 12 }]}>A post you like, so your editor sees the style you want.</Text>
      <View style={styles.refChips}>
        {SOCIAL.map((n) => (
          <Chip key={n} icon="link" iconSize={14} label={n} height={34} on={where === n} onPress={() => setWhere(n)} />
        ))}
      </View>
      <View style={styles.plink}>
        <Icon name="link" size={18} color={Color.text2} />
        <TextInput
          value={text}
          onChangeText={setText}
          placeholder={where && where !== 'Any link' ? `Paste the ${where} link` : 'Paste a link'}
          placeholderTextColor={Color.meta}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          selectionColor={Color.violet}
          keyboardAppearance="dark"
          returnKeyType="done"
          onSubmitEditing={() => url && onLink(url)}
          style={styles.plinkInput}
        />
      </View>
      <BigButton label="Add link" disabled={!url} onPress={() => url && onLink(url)} style={{ marginTop: 12 }} />
      <Pressable accessibilityRole="button" onPress={onPhotos} style={({ pressed }) => [styles.templateRow, { marginTop: 12 }, pressed && styles.rowPressed]}>
        <Icon name="image" size={18} color={Color.text2} />
        <Text style={[styles.lab, styles.flex]}>From Photos instead</Text>
        <Icon name="chev" size={16} />
      </Pressable>
      <View style={{ height: 12 }} />
    </View>
  );
}
