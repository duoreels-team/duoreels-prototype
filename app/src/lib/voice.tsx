/**
 * Voice, the same way everywhere (voice notes on the video, the voice brief, Record in
 * Add note). Works in Expo Go with expo-audio:
 *  • asks for the mic first; if it's off, a sheet sends you to Settings
 *  • switches the audio session to "record" (video keeps playing), then back after
 *  • HIGH_QUALITY m4a, with a live timer and a real waveform from the recorder's metering
 * Speech → text happens on the server: the clip is uploaded to "project-files" and the
 * "transcribe" Edge Function (Groq Whisper) returns segments with start/end times.
 *
 * Live mode (useVoiceRecorder({ live: true }), iPhone): words show up while you talk.
 *  • The main recorder records the whole note without a break (that's the file that is
 *    kept and transcribed once on stop, for exact text + times).
 *  • A second, small recorder rolls every 3 s (stop → keep the piece → record again) and
 *    each piece goes to the "transcribe-chunk" Edge Function in the background:
 *    at most 2 at a time, shown in order, the last piece's words sent as the prompt.
 *  • No network / busy / not deployed → the live words just pause; recording goes on.
 */
import { RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder, useAudioRecorderState, type RecordingOptions } from 'expo-audio';
import * as FileSystem from 'expo-file-system/legacy';
import { FunctionsHttpError } from '@supabase/supabase-js';
import { useEffect, useRef, useState } from 'react';
import { Linking, Modal, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BigButton } from '@/components/brand/bits';
import { Icon } from '@/components/brand/icons';
import { Color, Font } from '@/constants/brand';
import { safeFileName, uploadWithProgress } from '@/lib/storage';
import { supabase } from '@/lib/supabase';

export type Segment = { start: number; end: number; text: string };

const BARS = 32;

/** dB (-160…0) → 0…1 for the waveform. Quiet rooms sit around -50 dB. */
function level(db: number | undefined) {
  if (db === undefined || !Number.isFinite(db)) return 0;
  return Math.min(1, Math.max(0, (db + 55) / 50));
}

/** Small pieces for live words: 16 kHz mono AAC, ~12 KB per 3 s. */
const CHUNK_OPTIONS: RecordingOptions = { ...RecordingPresets.HIGH_QUALITY, sampleRate: 16000, numberOfChannels: 1, bitRate: 32000 };
const CHUNK_MS = 3000;
/** Dev-only trace for the live words (shows in the Expo terminal). */
const trace = (...a: unknown[]) => {
  if (__DEV__) console.log('[live]', ...a);
};
const MAX_IN_FLIGHT = 2;
const PAUSE_MS = 8000;

/** Two pieces of text side by side: no space between Chinese/Japanese characters. */
function joinWords(a: string, b: string) {
  if (!a) return b;
  if (!b) return a;
  const cjk = /[\u3000-\u9fff\uff00-\uffef]/;
  return cjk.test(a.slice(-1)) && cjk.test(b[0]) ? a + b : `${a} ${b}`;
}

export function useVoiceRecorder({ live = false }: { live?: boolean } = {}) {
  const recorder = useAudioRecorder({ ...RecordingPresets.HIGH_QUALITY, isMeteringEnabled: true });
  const chunker = useAudioRecorder(CHUNK_OPTIONS);
  const state = useAudioRecorderState(recorder, 80);
  const [recording, setRecording] = useState(false);
  const [denied, setDenied] = useState(false);
  const [levels, setLevels] = useState<number[]>([]);
  const lastMs = useRef(0);

  // ----- live words -----
  const liveOn = live && Platform.OS === 'ios';
  const [liveText, setLiveText] = useState('');
  const [liveBusy, setLiveBusy] = useState(false);
  const [liveActive, setLiveActive] = useState(false);
  const run = useRef(0); // which recording the results belong to
  const rollTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const rolling = useRef<Promise<void> | null>(null);
  const chunkOn = useRef(false);
  const queue = useRef<{ uri: string; i: number }[]>([]);
  const texts = useRef<(string | null)[]>([]);
  const inFlight = useRef(0);
  const pausedUntil = useRef(0);

  function shown() {
    let out = '';
    for (const t of texts.current) {
      if (t === null) break; // keep the order: wait for the earlier piece
      out = joinWords(out, t);
    }
    return out;
  }

  function refresh() {
    setLiveText(shown());
    setLiveBusy(inFlight.current > 0 || queue.current.length > 0);
  }

  async function sendPiece(piece: { uri: string; i: number }, myRun: number) {
    let text = '';
    try {
      if (Date.now() >= pausedUntil.current) {
        const audio = await FileSystem.readAsStringAsync(piece.uri, { encoding: FileSystem.EncodingType.Base64 });
        trace('send', piece.i, `${Math.round(audio.length / 1.37 / 1024)} KB`);
        const { data, error } = await supabase.functions.invoke<{ text: string }>('transcribe-chunk', { body: { audio, prompt: shown().slice(-200) } });
        trace('back', piece.i, error ? `error ${String(error.message)}` : JSON.stringify(data));
        if (error || !data) {
          // Not deployed / busy / offline: pause the live words for a bit; recording goes on.
          const status = error instanceof FunctionsHttpError ? (error.context as Response | undefined)?.status : undefined;
          pausedUntil.current = Date.now() + (status === 404 ? 30000 : PAUSE_MS);
        } else text = (data.text ?? '').trim();
      }
    } catch (e) {
      trace('piece failed', piece.i, String(e));
      pausedUntil.current = Date.now() + PAUSE_MS;
    }
    FileSystem.deleteAsync(piece.uri, { idempotent: true }).catch(() => {});
    if (myRun !== run.current) return;
    texts.current[piece.i] = text;
  }

  function pump() {
    const myRun = run.current;
    while (inFlight.current < MAX_IN_FLIGHT && queue.current.length) {
      const piece = queue.current.shift()!;
      inFlight.current += 1;
      sendPiece(piece, myRun).finally(() => {
        if (myRun !== run.current) return;
        inFlight.current -= 1;
        pump();
        refresh();
      });
    }
    refresh();
  }

  /** Stop the small recorder, hand its piece to the queue, and (if still going) record the next. */
  async function roll(again: boolean) {
    if (!chunkOn.current) return;
    try {
      await chunker.stop();
    } catch (e) {
      trace('chunk stop failed', String(e));
    }
    const uri = chunker.uri;
    trace('rolled', uri, JSON.stringify(chunker.getStatus()));
    if (again) {
      try {
        await chunker.prepareToRecordAsync();
        chunker.record();
      } catch (e) {
        trace('chunk restart failed', String(e));
        chunkOn.current = false; // live words stop; the main recording is untouched
        setLiveActive(false);
      }
    } else chunkOn.current = false;
    if (uri) {
      const i = texts.current.length;
      texts.current.push(null);
      queue.current.push({ uri, i });
      pump();
    }
  }

  function scheduleRoll() {
    rollTimer.current = setTimeout(() => {
      rolling.current = roll(true).finally(() => {
        rolling.current = null;
        if (chunkOn.current) scheduleRoll();
      });
    }, CHUNK_MS);
  }

  async function startLive() {
    run.current += 1;
    texts.current = [];
    queue.current = [];
    inFlight.current = 0;
    pausedUntil.current = 0;
    setLiveText('');
    setLiveBusy(false);
    trace('start', { liveOn, os: Platform.OS });
    if (!liveOn) return;
    try {
      await chunker.prepareToRecordAsync();
      chunker.record();
      trace('chunk recorder started', JSON.stringify(chunker.getStatus()), 'main', JSON.stringify(recorder.getStatus()));
      chunkOn.current = true;
      setLiveActive(true);
      scheduleRoll();
    } catch (e) {
      trace('chunk recorder could not start', String(e));
      chunkOn.current = false;
      setLiveActive(false);
    }
  }

  async function stopLive() {
    if (rollTimer.current) clearTimeout(rollTimer.current);
    rollTimer.current = null;
    if (rolling.current) await rolling.current;
    await roll(false); // the last piece still gets its words while the full text is made
  }

  /** Forget the live words (call when the final text has arrived). */
  function clearLive() {
    run.current += 1;
    queue.current = [];
    inFlight.current = 0;
    setLiveText('');
    setLiveBusy(false);
    setLiveActive(false);
  }

  useEffect(
    () => () => {
      if (rollTimer.current) clearTimeout(rollTimer.current);
      chunkOn.current = false;
    },
    [],
  );

  // One new bar per metering update while recording.
  useEffect(() => {
    if (!recording || !state.isRecording || state.durationMillis === lastMs.current) return;
    lastMs.current = state.durationMillis;
    setLevels((l) => [...l.slice(-(BARS - 1)), level(state.metering)]);
  }, [recording, state.isRecording, state.durationMillis, state.metering]);

  /** Starts recording. false when the mic is off (the Settings sheet opens) or it couldn't start. */
  async function start() {
    const perm = await requestRecordingPermissionsAsync();
    if (!perm.granted) {
      setDenied(true);
      return false;
    }
    try {
      // Recording and the video's sound at the same time, loud speaker, even on silent.
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true, interruptionMode: 'mixWithOthers' });
      await recorder.prepareToRecordAsync();
      recorder.record();
      lastMs.current = 0;
      setLevels([]);
      setRecording(true);
      await startLive();
      return true;
    } catch {
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});
      return false;
    }
  }

  /** Stops and hands back the local file, or null if nothing was recorded. */
  async function stop() {
    const seconds = Math.max(1, Math.round(state.durationMillis / 1000));
    setRecording(false);
    await stopLive();
    try {
      await recorder.stop();
    } catch {
      // already stopped
    }
    // Back to normal playback so the video's sound plays normally again.
    await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});
    const uri = recorder.uri ?? state.url ?? null;
    return uri ? { uri, seconds } : null;
  }

  const sheet = <MicOffSheet open={denied} onClose={() => setDenied(false)} />;

  return {
    start,
    stop,
    recording,
    seconds: Math.floor(state.durationMillis / 1000),
    levels,
    micSheet: sheet,
    /** Words so far while recording (live mode), in order. */
    liveText,
    /** A piece is on its way: show a soft "…". */
    liveBusy: liveActive && (recording || liveBusy),
    clearLive,
  };
}

/** Upload a clip and turn it into text segments. null = it failed; [] = nothing heard. */
export async function transcribeClip(localUri: string, folder: string): Promise<{ path: string | null; segments: Segment[] | null }> {
  let path: string;
  try {
    path = `${folder}/${Date.now()}-${safeFileName('voice.m4a')}`;
    await uploadWithProgress({ path, uri: localUri, name: 'voice.m4a', mimeType: 'audio/mp4' }).done;
  } catch {
    return { path: null, segments: null };
  }
  return { path, segments: await transcribePath(path) };
}

/** The whole recording (already in Storage) → segments with start/end times. null = it failed. */
export async function transcribePath(path: string): Promise<Segment[] | null> {
  try {
    const { data, error } = await supabase.functions.invoke<{ segments: Segment[] }>('transcribe', { body: { path } });
    if (error || !data) return null;
    return (data.segments ?? []).filter((s) => s.text?.trim());
  } catch {
    return null;
  }
}

/** Words while you talk: grey as they arrive, a soft "…" while the next piece is on its way. */
export function LiveCaption({ text, busy }: { text: string; busy: boolean }) {
  if (!text && !busy) return null;
  return (
    <Text style={styles.live} accessibilityLiveRegion="polite">
      {text}
      {busy ? <Text style={styles.liveDots}>{text ? ' …' : '…'}</Text> : null}
    </Text>
  );
}

/* ---------- live waveform from the mic ---------- */

export function LiveWave({ levels, bars = 16, height = 22, color = Color.white }: { levels: number[]; bars?: number; height?: number; color?: string }) {
  const shown = Array.from({ length: bars }, (_, i) => levels[levels.length - bars + i] ?? 0);
  return (
    <View style={[styles.wave, { height }]}>
      {shown.map((l, i) => (
        <View key={i} style={[styles.bar, { height: 3 + l * (height - 3), backgroundColor: color }]} />
      ))}
    </View>
  );
}

/* ---------- mic is off ---------- */

function MicOffSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={open} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close" />
      <View style={[styles.sheet, { paddingBottom: Math.max(30, insets.bottom + 8) }]}>
        <View style={styles.grab} />
        <View style={styles.micIcon}>
          <Icon name="mic" size={24} />
        </View>
        <Text style={styles.t20}>Turn on the microphone in Settings</Text>
        <Text style={styles.t15}>Duoreels needs the mic to turn your voice into notes. Switch on Microphone, then come back.</Text>
        <BigButton
          label="Open Settings"
          onPress={() => {
            onClose();
            Linking.openSettings();
          }}
          style={{ marginTop: 18 }}
        />
        <Pressable accessibilityRole="button" onPress={onClose} hitSlop={8} style={{ alignSelf: 'center', marginTop: 14 }}>
          <Text style={[styles.t15, { color: Color.meta, marginTop: 0 }]}>Not now</Text>
        </Pressable>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  wave: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  live: { fontFamily: Font.regular, fontSize: 15, lineHeight: 21, color: Color.text2, marginTop: 8 },
  liveDots: { color: Color.meta },
  bar: { width: 3, borderRadius: 2 },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)' },
  sheet: { backgroundColor: Color.surface, borderTopLeftRadius: 16, borderTopRightRadius: 16, paddingHorizontal: 16, paddingTop: 10 },
  grab: { alignSelf: 'center', width: 36, height: 5, borderRadius: 3, backgroundColor: '#3A3A42', marginBottom: 16 },
  micIcon: { width: 48, height: 48, borderRadius: 24, backgroundColor: Color.control, alignItems: 'center', justifyContent: 'center', marginBottom: 12 },
  t20: { fontFamily: Font.bold, fontSize: 20, lineHeight: 24, color: Color.white },
  t15: { fontFamily: Font.regular, fontSize: 15, lineHeight: 21, color: Color.text2, marginTop: 8 },
});
