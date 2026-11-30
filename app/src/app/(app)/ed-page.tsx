/**
 * Editor view · Edit my page (prototype V['ed-page'], 2edde01): Open for work, photo +
 * name + headline, About (Name / Headline / Reply time), Packages (edit, add, remove with
 * Undo), My reels (first 3 show on your card; show first / remove), Preview my page.
 * Demo state in ed-state; Leo stays a demo editor.
 */
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Avatar, BigButton, Section, Toggle } from '@/components/brand/bits';
import { Icon } from '@/components/brand/icons';
import { PageTop } from '@/components/brand/top-bar';
import { edStyles, List, Row, SecButton } from '@/components/editor/ed-bits';
import { ReelTile } from '@/components/market/bits';
import { Color, Font, Space, themed } from '@/constants/brand';
import { getEd, setEd, useEd, type Package } from '@/lib/ed-state';
import { SAMPLE_IMAGES } from '@/lib/sample-images';
import { useOverlay } from '@/providers/overlay-provider';

const DURS = ['0:42', '0:58', '0:31', '1:04', '0:47', '0:36'];
const reelImg = (i: number) => `rL${i + 1}` as keyof typeof SAMPLE_IMAGES;

type FieldKey = 'Name' | 'Headline' | 'Reply time';

export default function EdPageScreen() {
  const insets = useSafeAreaInsets();
  const ed = useEd();
  const { openSheet, toast } = useOverlay();
  const { width } = useWindowDimensions();
  const tileW = (width - 2 * Space.screenEdge - 2 * 8) / 3;
  const P = ed.page;

  const about: [FieldKey, string][] = [
    ['Name', 'Leo Park'],
    ['Headline', P.Headline],
    ['Reply time', P['Reply time']],
  ];

  function toggleOpen(on: boolean) {
    setEd({ open: on });
    toast(on ? 'Open for work · creators can invite you' : 'Paused · you won’t show in search', undefined, false);
  }

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <StatusBar style="light" />
      <PageTop
        title="Edit my page"
        sub="What creators see"
        right={
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Save"
            hitSlop={8}
            onPress={() => {
              router.back();
              toast('Page updated');
            }}
            style={({ pressed }) => [styles.save, pressed && { backgroundColor: Color.control }]}>
            <Text style={styles.saveText}>SAVE</Text>
          </Pressable>
        }
      />
      <ScrollView contentContainerStyle={[styles.pad, { paddingBottom: 40 + insets.bottom }]} keyboardShouldPersistTaps="handled">
        <View style={{ marginTop: 4 }}>
          <Row first title="Open for work" sub="Creators can find and invite you" right={<Toggle label="Open for work" on={ed.open} onChange={toggleOpen} />} />
        </View>

        <View style={styles.me}>
          <Pressable accessibilityRole="button" accessibilityLabel="Change photo" onPress={() => toast('Photo updated')} hitSlop={6} style={({ pressed }) => [pressed && { opacity: 0.6 }]}>
            <Avatar k="L" size={64} />
            <View style={styles.pencil}>
              <Icon name="pen" size={13} strokeWidth={1.9} />
            </View>
          </Pressable>
          <View style={styles.flex}>
            <Text style={edStyles.t17}>Leo Park</Text>
            <Text style={edStyles.meta}>{P.Headline}</Text>
          </View>
        </View>

        <Section title="About" />
        <List>
          {about.map(([k, v], i) => (
            <KvRow key={k} first={i === 0} k={k} v={v} onPress={() => openSheet(<FieldSheet k={k} value={v} />)} />
          ))}
        </List>

        <Section title="Packages" />
        <List>
          {ed.pk.map(([n, d, pr], i) => (
            <KvRow key={`${n}-${i}`} first={i === 0} k={`${n} · ${d}`} v={`$${pr}`} onPress={() => openSheet(<PackageSheet i={i} />)} />
          ))}
          <Pressable accessibilityRole="button" onPress={() => openSheet(<PackageSheet i={-1} />)} style={({ pressed }) => [styles.row, ed.pk.length > 0 && styles.rowLine, pressed && styles.rowPressed]}>
            <Icon name="plus" size={20} color={Color.violet} />
            <Text style={[edStyles.lab, styles.flex]}>Add a package</Text>
          </Pressable>
        </List>

        <View style={styles.sec}>
          <Text style={styles.secText}>MY REELS · {ed.reels} OF 6</Text>
          <Text style={edStyles.meta}>First 3 show on your card</Text>
        </View>
        <View style={styles.grid}>
          {Array.from({ length: ed.reels }, (_, i) => (
            <Pressable key={i} accessibilityRole="button" accessibilityLabel={`Reel ${i + 1}`} onPress={() => openSheet(<ReelSheet i={i} />)} style={({ pressed }) => [{ width: tileW }, pressed && { opacity: 0.8 }]}>
              <ReelTile img={reelImg(i)} dur={DURS[i]} />
            </Pressable>
          ))}
          {ed.reels < 6 && (
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                setEd((s) => ({ reels: Math.min(6, s.reels + 1) }));
                toast('Reel added from Photos');
              }}
              style={({ pressed }) => [styles.addreel, { width: tileW }, pressed && { backgroundColor: Color.surface }]}>
              <Icon name="plus" size={22} color={Color.text2} />
              <Text style={styles.addText}>Add reel</Text>
            </Pressable>
          )}
        </View>

        <SecButton label="Preview my page" icon="user" onPress={() => router.push('/editor/L')} style={{ marginTop: 22 }} />
      </ScrollView>
    </View>
  );
}

/** A row with the label on top (meta) and the value under it (prototype About / Packages rows). */
function KvRow({ k, v, first, onPress }: { k: string; v: string; first?: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={k} onPress={onPress} style={({ pressed }) => [styles.row, !first && styles.rowLine, pressed && styles.rowPressed]}>
      <View style={styles.flex}>
        <Text style={edStyles.meta}>{k}</Text>
        <Text style={[edStyles.lab, { marginTop: 2 }]}>{v}</Text>
      </View>
      <Icon name="chev" size={18} />
    </Pressable>
  );
}

/* prototype edEditField / edFieldSave */
function FieldSheet({ k, value }: { k: FieldKey; value: string }) {
  const { closeSheet, toast } = useOverlay();
  const [v, setV] = useState(value);
  function save() {
    const t = v.trim();
    if (t && k !== 'Name') setEd((s) => ({ page: { ...s.page, [k]: t } }));
    closeSheet();
    toast(`${k} updated`);
  }
  return (
    <View>
      <Text style={[edStyles.t20, { marginTop: 4, marginBottom: 12 }]}>{k}</Text>
      <TextInput value={v} onChangeText={setV} accessibilityLabel={k} selectionColor={Color.violet} keyboardAppearance="dark" returnKeyType="done" onSubmitEditing={save} style={styles.field} />
      <BigButton label="Save" onPress={save} style={{ marginTop: 14 }} />
      <View style={{ height: 12 }} />
    </View>
  );
}

/* prototype edPkg / edPkgSave / edPkgDel */
function PackageSheet({ i }: { i: number }) {
  const { closeSheet, toast } = useOverlay();
  const x: Package = i >= 0 ? getEd().pk[i] : ['Custom', '≤ 30 s · 1 round', 40];
  const [name, setName] = useState(x[0]);
  const [detail, setDetail] = useState(x[1]);
  const [price, setPrice] = useState(String(x[2]));

  function save() {
    const next: Package = [name.trim() || 'Custom', detail.trim(), Number(price.replace(/[^0-9.]/g, '')) || 0];
    setEd((s) => ({ pk: i >= 0 ? s.pk.map((p, j) => (j === i ? next : p)) : [...s.pk, next] }));
    closeSheet();
    toast(i >= 0 ? 'Package updated' : 'Package added');
  }

  function remove() {
    const gone = getEd().pk[i];
    setEd((s) => ({ pk: s.pk.filter((_, j) => j !== i) }));
    closeSheet();
    toast(`${gone[0]} removed`, () =>
      setEd((s) => {
        const pk = [...s.pk];
        pk.splice(i, 0, gone);
        return { pk };
      }),
    );
  }

  return (
    <View>
      <Text style={[edStyles.t20, { marginTop: 4, marginBottom: 12 }]}>{i >= 0 ? 'Edit package' : 'Add a package'}</Text>
      <Text style={[styles.lbl, { marginTop: 0 }]}>NAME</Text>
      <TextInput value={name} onChangeText={setName} accessibilityLabel="Name" selectionColor={Color.violet} keyboardAppearance="dark" style={styles.field} />
      <Text style={styles.lbl}>LENGTH AND ROUNDS</Text>
      <TextInput value={detail} onChangeText={setDetail} accessibilityLabel="Length and rounds" selectionColor={Color.violet} keyboardAppearance="dark" style={styles.field} />
      <Text style={styles.lbl}>PRICE</Text>
      <View style={[styles.field, styles.priceField]}>
        <Text style={edStyles.meta}>$</Text>
        <TextInput value={price} onChangeText={setPrice} accessibilityLabel="Price" inputMode="numeric" keyboardType="number-pad" selectionColor={Color.violet} keyboardAppearance="dark" style={styles.priceInput} />
      </View>
      <BigButton label="Save package" onPress={save} style={{ marginTop: 16 }} />
      {i >= 0 && (
        <Pressable accessibilityRole="button" onPress={remove} hitSlop={8} style={styles.remove}>
          <Text style={edStyles.meta}>Remove package</Text>
        </Pressable>
      )}
      <View style={{ height: 12 }} />
    </View>
  );
}

/* prototype edReelOpt / edReelFirst / edReelDel */
function ReelSheet({ i }: { i: number }) {
  const { closeSheet, toast } = useOverlay();
  return (
    <View>
      <View style={styles.reelHead}>
        <View style={styles.thumb}>
          <Image source={SAMPLE_IMAGES[reelImg(i)]} style={StyleSheet.absoluteFill} contentFit="cover" />
        </View>
        <Text style={edStyles.t17}>Reel {i + 1}</Text>
      </View>
      <List inSheet>
        <Row
          first
          icon="up"
          title="Show first"
          chevron={false}
          onPress={() => {
            closeSheet();
            toast('Moved to first');
          }}
        />
        <Row
          icon="trash"
          title="Remove from my page"
          dim
          chevron={false}
          onPress={() => {
            setEd((s) => ({ reels: Math.max(1, s.reels - 1) }));
            closeSheet();
            toast('Reel removed', () => setEd((s) => ({ reels: Math.min(6, s.reels + 1) })));
          }}
        />
      </List>
      <View style={{ height: 12 }} />
    </View>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: Color.black },
    pad: { paddingHorizontal: Space.screenEdge },
    flex: { flex: 1, minWidth: 0 },
    // .btn-card, 32 high: white outline, Big Shoulders 16 caps.
    save: { height: 32, paddingHorizontal: 14, marginRight: 6, borderRadius: 8, borderWidth: 1.5, borderColor: Color.white, alignItems: 'center', justifyContent: 'center' },
    saveText: { fontFamily: Font.display, fontSize: 16, lineHeight: 20, paddingTop: 2, letterSpacing: 0.48, color: Color.white },
    me: { flexDirection: 'row', alignItems: 'center', gap: 14, marginTop: 18 },
    pencil: { position: 'absolute', right: -2, bottom: -2, width: 26, height: 26, borderRadius: 13, backgroundColor: Color.control, borderWidth: 3, borderColor: Color.black, alignItems: 'center', justifyContent: 'center' },
    row: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, minHeight: 52 },
    rowLine: { borderTopWidth: 1, borderTopColor: '#2A2A2E' },
    rowPressed: { backgroundColor: '#26262A' },
    sec: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 22, marginBottom: 10 },
    secText: { fontFamily: Font.semibold, fontSize: 14, lineHeight: 20, letterSpacing: 1.4, color: Color.meta },
    grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    addreel: { aspectRatio: 9 / 13, borderRadius: 8, borderWidth: 1.5, borderStyle: 'dashed', borderColor: '#3A3A42', alignItems: 'center', justifyContent: 'center', gap: 4 },
    addText: { fontFamily: Font.semibold, fontSize: 13, lineHeight: 16, color: Color.text2 },
    lbl: { fontFamily: Font.semibold, fontSize: 14, lineHeight: 20, letterSpacing: 1.4, color: Color.meta, marginTop: 20, marginBottom: 8 },
    field: { height: 48, borderRadius: 8, paddingHorizontal: 14, backgroundColor: Color.surface, borderWidth: 1.5, borderColor: Color.control, fontFamily: Font.regular, fontSize: 15, color: Color.white },
    priceField: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    priceInput: { flex: 1, height: 44, fontFamily: Font.semibold, fontSize: 17, color: Color.white },
    remove: { alignSelf: 'center', marginTop: 12, padding: 6 },
    reelHead: { flexDirection: 'row', gap: 12, alignItems: 'center', marginTop: 4, marginBottom: 14 },
    thumb: { width: 42, height: 60, borderRadius: 6, overflow: 'hidden', backgroundColor: Color.control },
  }),
);
