/**
 * Save notes (prototype exportNotes, 22e64a7): the ⤓ next to "Notes" / "<Creator>’s notes".
 *  • PDF — every note with its frame and time, A4, then the share sheet (Files, AirDrop…)
 *  • Images — one picture per note (the frame at that second with the note on it), to Photos
 *  • Copy as text — "<Project> · vN" and "0:12  note" lines
 */
import { Image } from 'expo-image';
import { useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View, type ViewInstance } from 'react-native';
import { captureRef } from 'react-native-view-shot';

import { Icon } from '@/components/brand/icons';
import { List, Row } from '@/components/editor/ed-bits';
import { DrawingOverlay } from '@/components/review/draw-layer';
import { FrameNotes } from '@/components/review/frame-notes';
import { Color, Font, themed } from '@/constants/brand';
import { saveErrorCode, saveErrorText, savePictureToPhotos } from '@/lib/download';
import { copyNotesText, frameAt, saveNotesPdf, type SaveNote } from '@/lib/save-notes';
import { useSignedUrl } from '@/lib/storage';
import { useOverlay } from '@/providers/overlay-provider';

/** The ⤓ button after the sheet title (prototype .nhead .nexp: 32×32, dl 20 / 1.7, #bbb, no circle). */
export function SaveNotesButton({ onPress }: { onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="Save notes as PDF or images" onPress={onPress} hitSlop={6} style={styles.nexp}>
      {({ pressed }) => <Icon name="dl" size={20} strokeWidth={1.7} color={pressed ? Color.white : '#BBBBBB'} />}
    </Pressable>
  );
}

const CARD_W = 360;
const CARD_H = 640;

type Busy = null | 'pdf' | 'img' | 'text';

export function SaveNotesSheet({ title, projectName, rows }: { title: string; projectName: string; rows: SaveNote[] }) {
  const { closeSheet, toast } = useOverlay();
  const [busy, setBusy] = useState<Busy>(null);
  const [step, setStep] = useState(0);
  const [shot, setShot] = useState<{ row: SaveNote; frame: string | null } | null>(null);
  const card = useRef<ViewInstance | null>(null);
  const loaded = useRef<(() => void) | null>(null);
  const none = rows.length === 0;

  async function pdf() {
    if (busy || none) return;
    setBusy('pdf');
    try {
      await saveNotesPdf(title, projectName, rows);
      closeSheet();
    } catch (e) {
      console.warn('[save notes] pdf failed', e);
      toast(String((e as Error)?.message) === 'web' ? 'Saving a PDF works on the phone' : 'Couldn’t make the PDF · try again', undefined, false);
    } finally {
      setBusy(null);
    }
  }

  /** Show one card off-screen, wait for its picture, take it as a JPEG. */
  async function capture(row: SaveNote) {
    const frame = await frameAt(row.note, row.version, projectName);
    const ready = new Promise<void>((res) => {
      loaded.current = res;
      setTimeout(res, 4000); // never wait forever for a picture
    });
    setShot({ row, frame });
    if (frame) await ready;
    await new Promise((r) => setTimeout(r, 450)); // the note fades in on the frame
    return captureRef(card as Parameters<typeof captureRef>[0], { format: 'jpg', quality: 0.9, result: 'tmpfile', width: CARD_W * 3, height: CARD_H * 3 });
  }

  async function images() {
    if (busy || none) return;
    setBusy('img');
    let saved = 0;
    try {
      for (const row of rows) {
        setStep(saved + 1);
        const file = await capture(row);
        await savePictureToPhotos(file);
        saved++;
      }
      closeSheet();
      toast(`Saved ${saved} image${saved === 1 ? '' : 's'} to Photos`);
    } catch (e) {
      console.warn('[save notes] images failed after', saved, e);
      toast(saved ? `Saved ${saved} of ${rows.length} · ${saveErrorText(saveErrorCode(e))}` : saveErrorText(saveErrorCode(e)), undefined, false);
    } finally {
      setShot(null);
      setBusy(null);
    }
  }

  async function text() {
    if (busy || none) return;
    try {
      await copyNotesText(title, rows);
      closeSheet();
      toast('Notes copied');
    } catch (e) {
      console.warn('[save notes] copy failed', e);
      toast('Couldn’t copy the notes · try again', undefined, false);
    }
  }

  return (
    <View>
      <Text style={styles.t20}>Save notes</Text>
      <Text style={styles.meta}>
        {title} · {rows.length} note{rows.length === 1 ? '' : 's'}
      </Text>
      <List inSheet style={{ marginTop: 6 }}>
        <Row first icon="dl" title="PDF" sub={busy === 'pdf' ? 'Making the PDF…' : 'Every note with its frame and time'} onPress={none ? undefined : pdf} dim={none} />
        <Row icon="image" title="Images" sub={busy === 'img' ? `Saving ${step} of ${rows.length}…` : 'One picture per note, saved to Photos'} onPress={none ? undefined : images} dim={none} />
        <Row icon="pen" title="Copy as text" sub="Times and notes, to paste anywhere" onPress={none ? undefined : text} dim={none} />
      </List>
      {none && <Text style={[styles.meta, { marginTop: 10, marginBottom: 0 }]}>No notes here yet · add one first.</Text>}

      {/* The picture being saved: drawn off-screen, never seen. */}
      {shot && (
        <View style={styles.offscreen} pointerEvents="none">
          <View ref={card} collapsable={false} style={styles.card}>
            {shot.frame ? (
              <Image source={{ uri: shot.frame }} style={StyleSheet.absoluteFill} contentFit="cover" onLoad={() => loaded.current?.()} onError={() => loaded.current?.()} />
            ) : null}
            <CardDrawing row={shot.row} />
            <FrameNotes notes={[shot.row.note]} hasDrawing={!!(shot.row.note.drawing_path || shot.row.note.drawing_svg)} />
          </View>
        </View>
      )}
    </View>
  );
}

function CardDrawing({ row }: { row: SaveNote }) {
  const url = useSignedUrl(row.note.drawing_path);
  if (url) return <Image source={{ uri: url }} style={StyleSheet.absoluteFill} contentFit="fill" />;
  if (row.note.drawing_svg) return <DrawingOverlay svg={row.note.drawing_svg} />;
  return null;
}

const styles = themed(() =>
  StyleSheet.create({
    // prototype: <h3 class="t20" style="margin:4px 0 2px">, <p class="meta" style="margin:0 0 8px">
    t20: { fontFamily: Font.bold, fontSize: 20, lineHeight: 24, color: Color.white, marginTop: 4, marginBottom: 2 },
    meta: { fontFamily: Font.regular, fontSize: 14, lineHeight: 20, color: Color.meta, marginBottom: 8 },
    // prototype .nexp: 32×32, margin 0 auto 0 4px
    nexp: { width: 32, height: 32, marginLeft: 4, marginRight: 'auto', alignItems: 'center', justifyContent: 'center' },
    offscreen: { position: 'absolute', left: -CARD_W * 4, top: 0, width: CARD_W, height: CARD_H },
    card: { width: CARD_W, height: CARD_H, backgroundColor: Color.black, overflow: 'hidden' },
  }),
);
